import { asyncRouter } from '../router.js';
import { hashSecret, verifySecret, dummyHash } from '../password.js';
import { db, transaction, HttpError, newUid } from '../db.js';
import { setSession, clearSession, requireAuth, loginLimiter, registerLimiter } from '../auth.js';
import { generateTronWallet, encrypt } from '../crypto.js';

const r = asyncRouter();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

r.post('/register', registerLimiter, async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const name = String(req.body.name || '').replace(/[\u0000-\u001f<>]/g, '').trim();
  const password = String(req.body.password || '');
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Email inválido');
  if (name.length < 2) throw new HttpError(400, 'Ingresá tu nombre');
  if (email.length > 254 || name.length > 80 || password.length > 128) throw new HttpError(400, 'Algún dato es demasiado largo');
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password))
    throw new HttpError(400, 'La contraseña debe tener al menos 8 caracteres, con letras y números');
  if (await db.prepare('SELECT 1 FROM users WHERE email = ?').get(email))
    throw new HttpError(409, 'Ya existe una cuenta con ese email');

  const hash = await hashSecret(password);
  const wallet = generateTronWallet();
  const uid = await newUid();
  const user = await transaction(async () => {
    const { lastInsertRowid: id } = await db
      .prepare('INSERT INTO users (email, name, password_hash, uid) VALUES (?, ?, ?, ?)')
      .run(email, name, hash, uid);
    await db.prepare('INSERT INTO balances (user_id) VALUES (?)').run(id);
    await db.prepare(
      "INSERT INTO wallets (user_id, address, type, label, enc_private_key) VALUES (?, ?, 'custodial', 'Wallet Hashpay', ?)"
    ).run(id, wallet.address, encrypt(wallet.privateKeyHex));
    return await db.prepare('SELECT id, uid, email, name, created_at FROM users WHERE id = ?').get(id);
  }).catch((e) => {
    if (/UNIQUE.*users\.email/.test(e.message)) throw new HttpError(409, 'Ya existe una cuenta con ese email');
    throw e;
  });
  await setSession(req, res, user);
  res.status(201).json({ user });
});

r.post('/login', loginLimiter, async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '').slice(0, 128);
  const row = await db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  const ok = await verifySecret(password, row ? row.password_hash : await dummyHash());
  if (!row || !ok) throw new HttpError(401, 'Email o contraseña incorrectos');
  await req.resetLimiter();
  const user = { id: row.id, uid: row.uid, email: row.email, name: row.name, created_at: row.created_at };
  await setSession(req, res, user);
  res.json({ user });
});

r.post('/logout', async (req, res) => {
  await clearSession(req, res);
  res.json({ ok: true });
});

r.get('/me', requireAuth, async (req, res) => res.json({ user: req.user }));

export default r;
