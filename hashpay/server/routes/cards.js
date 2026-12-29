import { asyncRouter } from '../router.js';
import { verifySecret } from '../password.js';
import { db, hit, clearHits, HttpError } from '../db.js';
import { requireAuth } from '../auth.js';

const r = asyncRouter();
r.use(requireAuth);

const BRANDS = ['visa', 'mastercard', 'amex', 'discover', 'other'];
const MAX_CARDS = 5;
export const CONSENT_VERSION = '2026-12';

// Anti "card testing": máximo de intentos de alta por usuario y hora
async function limitAttempts(userId) {
  if (!(await hit('card|' + userId, 10, 3600_000))) throw new HttpError(429, 'Demasiados intentos. Probá de nuevo en una hora.');
}

// Las operaciones sobre tarjetas requieren volver a ingresar la contraseña
export async function verifyPassword(userId, password) {
  if (!(await hit('pw|' + userId, 10, 3600_000))) throw new HttpError(429, 'Demasiados intentos. Probá de nuevo en una hora.');
  const row = await db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId);
  if (!password || !(await verifySecret(String(password).slice(0, 128), row.password_hash)))
    throw new HttpError(401, 'Contraseña incorrecta');
  await clearHits('pw|' + userId);
}

const isExpired = (c) => {
  const now = new Date();
  return c.exp_year < now.getFullYear() || (c.exp_year === now.getFullYear() && c.exp_month < now.getMonth() + 1);
};

const list = async (userId) =>
  (await db.prepare('SELECT * FROM cards WHERE user_id = ? ORDER BY is_default DESC, id').all(userId)).map((c) => ({
    id: c.id, brand: c.brand, last4: c.last4, expMonth: c.exp_month, expYear: c.exp_year,
    holder: c.holder, isDefault: !!c.is_default, expired: isExpired(c), createdAt: c.created_at + 'Z',
  }));

r.get('/', async (req, res) => res.json({ cards: await list(req.user.id), max: MAX_CARDS }));

// El frontend valida el número (Luhn) y solo envía marca + últimos 4 dígitos:
// el PAN completo y el CVV nunca llegan al servidor (en producción: token del procesador PCI-DSS).
r.post('/', async (req, res) => {
  await limitAttempts(req.user.id);
  await verifyPassword(req.user.id, req.body.password);
  if (req.body.consent !== true) throw new HttpError(400, 'Tenés que aceptar la autorización de uso de la tarjeta');
  if (req.body.pan || req.body.number || req.body.cvv) throw new HttpError(400, 'Datos no permitidos');

  const brand = String(req.body.brand || '').toLowerCase();
  const last4 = String(req.body.last4 || '');
  const expMonth = Number(req.body.expMonth);
  const expYear = Number(req.body.expYear);
  const holder = String(req.body.holder || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  if (!BRANDS.includes(brand) || !/^\d{4}$/.test(last4)) throw new HttpError(400, 'Tarjeta inválida');
  if (!(expMonth >= 1 && expMonth <= 12) || !(expYear >= 2000 && expYear <= 2100)) throw new HttpError(400, 'Vencimiento inválido');
  if (isExpired({ exp_month: expMonth, exp_year: expYear })) throw new HttpError(400, 'La tarjeta está vencida');
  if (holder.length < 3 || !/^[\p{L} .'-]+$/u.test(holder)) throw new HttpError(400, 'Ingresá el titular como figura en la tarjeta');

  const cards = await list(req.user.id);
  if (cards.length >= MAX_CARDS) throw new HttpError(400, `Máximo ${MAX_CARDS} tarjetas`);
  if (cards.some((c) => c.brand === brand && c.last4 === last4 && c.expMonth === expMonth && c.expYear === expYear))
    throw new HttpError(409, 'Esa tarjeta ya está guardada');

  await db.prepare(
    `INSERT INTO cards (user_id, brand, last4, exp_month, exp_year, holder, is_default, consent_at, consent_version)
     VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), ?)`
  ).run(req.user.id, brand, last4, expMonth, expYear, holder.toUpperCase(), cards.length ? 0 : 1, CONSENT_VERSION);
  res.status(201).json({ cards: await list(req.user.id), max: MAX_CARDS });
});

r.post('/:id/default', async (req, res) => {
  const id = Number(req.params.id);
  if (!await db.prepare('SELECT 1 FROM cards WHERE id = ? AND user_id = ?').get(id, req.user.id)) throw new HttpError(404, 'Tarjeta no encontrada');
  await db.prepare('UPDATE cards SET is_default = (id = ?) WHERE user_id = ?').run(id, req.user.id);
  res.json({ cards: await list(req.user.id), max: MAX_CARDS });
});

r.delete('/:id', async (req, res) => {
  await verifyPassword(req.user.id, req.body?.password);
  const id = Number(req.params.id);
  const card = await db.prepare('SELECT is_default FROM cards WHERE id = ? AND user_id = ?').get(id, req.user.id);
  if (!card) throw new HttpError(404, 'Tarjeta no encontrada');
  await db.prepare('DELETE FROM cards WHERE id = ?').run(id);
  if (card.is_default) {
    const next = await db.prepare('SELECT id FROM cards WHERE user_id = ? ORDER BY id LIMIT 1').get(req.user.id);
    if (next) await db.prepare('UPDATE cards SET is_default = 1 WHERE id = ?').run(next.id);
  }
  res.json({ cards: await list(req.user.id), max: MAX_CARDS });
});

export default r;
