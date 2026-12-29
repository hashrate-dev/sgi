import { asyncRouter } from '../router.js';
import crypto from 'node:crypto';
import { hashSecret, verifySecret } from '../password.js';
import { db, transaction, getBalance, addBalance, HttpError } from '../db.js';
import { requireAuth, userLimit } from '../auth.js';
import { encrypt, decrypt } from '../crypto.js';
import { WALLET_ENC_KEY } from '../config.js';
import { verifyPassword } from './cards.js';
import { findRecipient } from './wallet.js';
import { background, ensureFees, kick, queueOp, syncOps } from '../chain.js';

// Tarjeta de débito virtual Hashpay (SIMULADA): paga con el saldo USDT y solo funciona entre cuentas Hashpay.
// Una tarjeta aceptada en comercios reales requiere un emisor licenciado (BIN sponsor).
const r = asyncRouter();
r.use(requireAuth);
const payLimit = userLimit('pay', 30);
r.use((req, res, next) => (req.method === 'POST' ? payLimit(req, res, next) : next()));

const MAX_PIN_FAILS = 5;
const CHARGE_TTL = 24 * 3600_000;
const MAX_OPEN_CHARGES = 20;
const LIMIT_CAP = 10000; // USDT
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // sin 0/O ni 1/I

const checkPassword = verifyPassword;

function validPin(pin) {
  const p = String(pin ?? '');
  if (!/^\d{4}$/.test(p)) throw new HttpError(400, 'El PIN tiene que tener 4 números');
  if (/^(\d)\1{3}$/.test(p) || '0123456789'.includes(p) || '9876543210'.includes(p))
    throw new HttpError(400, 'Elegí un PIN menos obvio (no 1234 ni 1111)');
  return p;
}

// Prefijo 9990: fuera de los rangos de Visa/Mastercard/Amex, para que nunca coincida con una tarjeta real
function newNumber() {
  let n = '9990';
  while (n.length < 15) n += crypto.randomInt(10);
  let sum = 0;
  for (let i = 0; i < 15; i++) {
    let d = +n[14 - i];
    if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return n + ((10 - (sum % 10)) % 10);
}

// El código de seguridad no se guarda: se deriva del número con una clave del servidor
const cvvOf = (number) =>
  String(crypto.createHmac('sha256', WALLET_ENC_KEY).update('cvv:' + number).digest().readUInt32BE(0) % 1000).padStart(3, '0');

const newCode = () => Array.from({ length: 8 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');

const getCard = async (userId) => await db.prepare('SELECT * FROM virtual_cards WHERE user_id = ?').get(userId);
const needCard = async (userId) => {
  const c = await getCard(userId);
  if (!c) throw new HttpError(404, 'Todavía no creaste tu tarjeta virtual');
  return c;
};
const spent24h = async (userId) =>
  (await db.prepare(
    "SELECT COALESCE(SUM(usdt_micro), 0) AS m FROM transactions WHERE user_id = ? AND type = 'withdraw' AND network = 'CARD' AND status != 'failed' AND created_at >= datetime('now', '-1 day')"
  ).get(userId)).m;

async function cardJson(userId) {
  const c = await getCard(userId);
  return c && {
    last4: c.last4, expMonth: c.exp_month, expYear: c.exp_year, holder: c.holder,
    frozen: !!c.frozen, pinBlocked: c.pin_fails >= MAX_PIN_FAILS,
    limitTx: c.limit_tx_micro / 1e6, limitDay: c.limit_day_micro / 1e6, spentDay: await spent24h(userId) / 1e6,
  };
}

const chargeStatus = (c) => (c.status === 'open' && c.expires_at < Date.now() ? 'expired' : c.status);
const CHARGE_SQL = `SELECT ch.*, (SELECT tx_hash FROM chain_ops o WHERE o.charge_id = ch.id) AS tx_hash, (SELECT status FROM chain_ops o WHERE o.charge_id = ch.id) AS op_status, m.name AS m_name, m.uid AS m_uid, p.name AS p_name, p.uid AS p_uid
  FROM charges ch JOIN users m ON m.id = ch.merchant_id LEFT JOIN users p ON p.id = ch.payer_id`;
function chargeJson(c, userId) {
  const mine = c.merchant_id === userId;
  return {
    code: c.code, amount: c.usdt_micro / 1e6, concept: c.concept, status: chargeStatus(c), mine,
    merchant: { name: c.m_name.split(' ')[0], uid: c.m_uid },
    payer: c.payer_id && (mine || c.payer_id === userId) ? { name: c.p_name.split(' ')[0], uid: c.p_uid } : null,
    createdAt: c.created_at, expiresAt: c.expires_at, paidAt: c.paid_at,
    txHash: c.tx_hash || null, chainStatus: c.op_status === 'queued' ? 'pending' : c.op_status || null,
  };
}
async function findCharge(raw) {
  const code = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const c = code.length === 8 && await db.prepare(CHARGE_SQL + ' WHERE ch.code = ?').get(code);
  if (!c) throw new HttpError(404, 'No existe ningún cobro con ese código');
  return c;
}

r.get('/', async (req, res) => {
  const charges = await db.prepare(CHARGE_SQL + ' WHERE ch.merchant_id = ? AND ch.direct_key IS NULL ORDER BY ch.id DESC LIMIT 10').all(req.user.id);
  res.json({ card: await cardJson(req.user.id) ?? null, charges: charges.map((c) => chargeJson(c, req.user.id)) });
});

// ---------- Tarjeta ----------
function issue(user) {
  const number = newNumber();
  const now = new Date();
  return [encrypt(number), number.slice(-4), now.getMonth() + 1, now.getFullYear() + 4, user.name.toUpperCase().slice(0, 40)];
}

r.post('/card', async (req, res) => {
  if (await getCard(req.user.id)) throw new HttpError(409, 'Ya tenés una tarjeta virtual');
  const pin = validPin(req.body.pin);
  await checkPassword(req.user.id, req.body.password);
  await db.prepare('INSERT INTO virtual_cards (enc_number, last4, exp_month, exp_year, holder, pin_hash, user_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(...issue(req.user), await hashSecret(pin), req.user.id);
  res.status(201).json({ card: await cardJson(req.user.id) });
});

// Reemplaza el número (si se filtró). El PIN y los límites se mantienen.
r.post('/card/replace', async (req, res) => {
  await needCard(req.user.id);
  await checkPassword(req.user.id, req.body.password);
  await db.prepare('UPDATE virtual_cards SET enc_number = ?, last4 = ?, exp_month = ?, exp_year = ?, holder = ? WHERE user_id = ?')
    .run(...issue(req.user), req.user.id);
  res.json({ card: await cardJson(req.user.id) });
});

r.post('/card/reveal', async (req, res) => {
  const c = await needCard(req.user.id);
  await checkPassword(req.user.id, req.body.password);
  const number = decrypt(c.enc_number);
  res.set('Cache-Control', 'no-store').json({ number, cvv: cvvOf(number) });
});

r.post('/card/freeze', async (req, res) => {
  await needCard(req.user.id);
  await db.prepare('UPDATE virtual_cards SET frozen = ? WHERE user_id = ?').run(req.body.frozen === true ? 1 : 0, req.user.id);
  res.json({ card: await cardJson(req.user.id) });
});

r.post('/card/pin', async (req, res) => {
  await needCard(req.user.id);
  const pin = validPin(req.body.pin);
  await checkPassword(req.user.id, req.body.password);
  await db.prepare('UPDATE virtual_cards SET pin_hash = ?, pin_fails = 0 WHERE user_id = ?').run(await hashSecret(pin), req.user.id);
  res.json({ card: await cardJson(req.user.id) });
});

r.post('/card/limits', async (req, res) => {
  await needCard(req.user.id);
  const tx = Number(req.body.limitTx), day = Number(req.body.limitDay);
  if (![tx, day].every((n) => Number.isFinite(n) && n >= 1 && n <= LIMIT_CAP))
    throw new HttpError(400, `Los límites van de 1 a ${LIMIT_CAP} USDT`);
  if (tx > day) throw new HttpError(400, 'El límite por pago no puede superar el diario');
  await checkPassword(req.user.id, req.body.password);
  await db.prepare('UPDATE virtual_cards SET limit_tx_micro = ?, limit_day_micro = ? WHERE user_id = ?')
    .run(Math.round(tx * 1e6), Math.round(day * 1e6), req.user.id);
  res.json({ card: await cardJson(req.user.id) });
});

// ---------- Cobros ----------
function parseAmount(amount) {
  const micro = Math.round(Number(amount) * 1e6);
  if (!Number.isFinite(micro) || micro < 10_000) throw new HttpError(400, 'Monto mínimo: 0.01 USDT');
  if (micro > LIMIT_CAP * 1e6) throw new HttpError(400, `Monto máximo: ${LIMIT_CAP} USDT`);
  return micro;
}
const cleanConcept = (s) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 60) || null;

r.post('/charges', async (req, res) => {
  const micro = parseAmount(req.body.amount);
  const concept = cleanConcept(req.body.concept);
  const now = Date.now();
  const { n: open } = await db.prepare("SELECT COUNT(*) AS n FROM charges WHERE merchant_id = ? AND status = 'open' AND expires_at > ?").get(req.user.id, now);
  if (open >= MAX_OPEN_CHARGES) throw new HttpError(400, 'Tenés demasiados cobros abiertos. Cancelá alguno.');
  const code = newCode();
  await db.prepare('INSERT INTO charges (code, merchant_id, usdt_micro, concept, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(code, req.user.id, micro, concept, now, now + CHARGE_TTL);
  res.status(201).json({ charge: chargeJson(await findCharge(code), req.user.id) });
});

r.get('/charges/:code', async (req, res) => {
  const c = await findCharge(req.params.code);
  if (c.op_status === 'queued' || c.op_status === 'broadcast') background(syncOps());
  res.json({ charge: chargeJson(c, req.user.id) });
});

r.post('/charges/:code/cancel', async (req, res) => {
  const c = await findCharge(req.params.code);
  const out = await db.prepare("UPDATE charges SET status = 'cancelled' WHERE id = ? AND merchant_id = ? AND status = 'open'").run(c.id, req.user.id);
  if (!out.changes) throw new HttpError(409, 'Ese cobro no se puede cancelar');
  res.json({ charge: chargeJson(await findCharge(c.code), req.user.id) });
});

const STATUS_MSG = { paid: 'Este cobro ya fue pagado', cancelled: 'El cobro fue cancelado', expired: 'El cobro venció' };

// Controles comunes a todo pago con tarjeta. Va fuera de la transacción: el intento fallido de PIN tiene que quedar registrado.
async function authorizeCard(uid, pin) {
  const card = await needCard(uid);
  if (card.frozen) throw new HttpError(403, 'Tu tarjeta está congelada. Descongelala para pagar.');
  if (card.pin_fails >= MAX_PIN_FAILS) throw new HttpError(403, 'PIN bloqueado por intentos fallidos. Creá uno nuevo con tu contraseña.');
  // El intento se cuenta antes de comparar: así no se pueden probar muchos PIN en paralelo
  const blocked = 'PIN bloqueado por intentos fallidos. Creá uno nuevo con tu contraseña.';
  const now = await db.prepare('UPDATE virtual_cards SET pin_fails = pin_fails + 1 WHERE user_id = ? AND pin_fails < ? RETURNING pin_fails').get(uid, MAX_PIN_FAILS);
  if (!now) throw new HttpError(403, blocked);
  if (!(await verifySecret(String(pin ?? '').slice(0, 8), card.pin_hash))) {
    const left = MAX_PIN_FAILS - now.pin_fails;
    throw new HttpError(403, left ? `PIN incorrecto. Te ${left === 1 ? 'queda 1 intento' : `quedan ${left} intentos`}.` : blocked);
  }
  await db.prepare('UPDATE virtual_cards SET pin_fails = 0 WHERE user_id = ?').run(uid);
  return card;
}

// Límites + movimiento de saldos + historial. Llamar siempre dentro de transaction().
async function settle(card, toId, m, concept, chargeId) {
  const uid = card.user_id;
  if (m > card.limit_tx_micro) throw new HttpError(400, `Supera tu límite por pago (${card.limit_tx_micro / 1e6} USDT)`);
  if (await spent24h(uid) + m > card.limit_day_micro) throw new HttpError(400, `Supera tu límite diario (${card.limit_day_micro / 1e6} USDT)`);
  await addBalance(uid, -m);
  const op = await queueOp({ fromUser: uid, toUser: toId, micro: m, chargeId });
  const ins = db.prepare(
    `INSERT INTO transactions (user_id, type, status, usdt_micro, fee_usdt_micro, network, address, counterparty_id, memo, card_last4, op_id)
     VALUES (?, ?, 'pending', ?, 0, 'CARD', ?, ?, ?, ?, ?)`
  );
  await ins.run(toId, 'deposit', m, op.from, uid, concept, null, op.id);
  await ins.run(uid, 'withdraw', m, op.to, toId, concept, card.last4, op.id);
  return op.id;
}

const paidJson = async (code, uid) => ({ charge: chargeJson(await findCharge(code), uid), card: await cardJson(uid), balanceUsdt: await getBalance(uid) / 1e6 });

r.post('/charges/:code/pay', async (req, res) => {
  const uid = req.user.id;
  const found = await findCharge(req.params.code);
  if (found.merchant_id === uid) throw new HttpError(400, 'No podés pagar tu propio cobro');
  await needCard(uid);
  if (STATUS_MSG[chargeStatus(found)]) throw new HttpError(409, STATUS_MSG[chargeStatus(found)]);
  const card = await authorizeCard(uid, req.body.pin);
  await ensureFees(uid, { toUser: found.merchant_id }, found.usdt_micro);
  // Todo o nada: el cobro se marca pagado una sola vez y el envío queda encolado
  const opId = await transaction(async () => {
    const now = Date.now();
    const upd = await db.prepare("UPDATE charges SET status = 'paid', payer_id = ?, paid_at = ? WHERE id = ? AND status = 'open' AND expires_at > ?").run(uid, now, found.id, now);
    if (upd.changes !== 1) throw new HttpError(409, 'Este cobro ya no está disponible');
    return settle(card, found.merchant_id, found.usdt_micro, found.concept, found.id);
  });
  await kick(opId);
  res.status(201).json(await paidJson(found.code, uid));
});

// Pago directo a una persona, sin cobro previo. `key` identifica el intento: repetirlo no vuelve a debitar.
r.post('/direct', async (req, res) => {
  const uid = req.user.id;
  const key = String(req.body.key || '');
  if (!/^[a-f0-9]{32}$/.test(key)) throw new HttpError(400, 'Pago inválido. Volvé a intentarlo.');
  const micro = parseAmount(req.body.amount);
  const concept = cleanConcept(req.body.concept);
  const to = await findRecipient(req.body.to);
  if (!to) throw new HttpError(404, 'No existe ninguna cuenta Hashpay con ese email o ID');
  if (to.user_id === uid) throw new HttpError(400, 'No podés pagarte a vos mismo');
  const card = await authorizeCard(uid, req.body.pin);
  if (!(await db.prepare('SELECT 1 FROM charges WHERE payer_id = ? AND direct_key = ?').get(uid, key))) await ensureFees(uid, { toUser: to.user_id }, micro);
  const { code, opId } = await transaction(async () => {
    const prev = await db.prepare('SELECT code, merchant_id, usdt_micro FROM charges WHERE payer_id = ? AND direct_key = ?').get(uid, key);
    if (prev) {
      if (prev.merchant_id !== to.user_id || prev.usdt_micro !== micro) throw new HttpError(409, 'Ese pago ya se hizo con otros datos');
      return { code: prev.code };
    }
    const now = Date.now(), c = newCode();
    const { lastInsertRowid: chargeId } = await db.prepare("INSERT INTO charges (code, merchant_id, usdt_micro, concept, status, payer_id, created_at, expires_at, paid_at, direct_key) VALUES (?, ?, ?, ?, 'paid', ?, ?, ?, ?, ?)")
      .run(c, to.user_id, micro, concept, uid, now, now, now, key);
    return { code: c, opId: await settle(card, to.user_id, micro, concept, chargeId) };
  });
  if (opId) await kick(opId);
  res.status(201).json(await paidJson(code, uid));
});

// ---------- Pago acercando el celular ----------
// El celular muestra un código de un solo uso y el punto de cobro lo lee. El código solo une el cobro con ese
// celular: no lleva datos de la tarjeta ni autoriza el débito. Quien paga ve el monto y confirma con su PIN.
const TAP_TTL = 60_000;

r.post('/tap', async (req, res) => {
  const card = await needCard(req.user.id);
  if (card.frozen) throw new HttpError(403, 'Tu tarjeta está congelada. Descongelala para pagar.');
  if (card.pin_fails >= MAX_PIN_FAILS) throw new HttpError(403, 'PIN bloqueado por intentos fallidos. Creá uno nuevo con tu contraseña.');
  const now = Date.now();
  const token = crypto.randomBytes(16).toString('hex');
  // Uno activo por persona; de paso se limpian los vencidos
  await db.prepare('DELETE FROM taps WHERE user_id = ? OR expires_at < ?').run(req.user.id, now);
  await db.prepare('INSERT INTO taps (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, req.user.id, now + TAP_TTL);
  res.status(201).set('Cache-Control', 'no-store').json({ token, ttl: TAP_TTL });
});

// El celular consulta si ya lo leyeron
r.get('/tap/:token', async (req, res) => {
  const t = await db.prepare('SELECT charge FROM taps WHERE token = ? AND user_id = ? AND expires_at >= ?').get(req.params.token, req.user.id, Date.now());
  if (!t) throw new HttpError(404, 'El código venció');
  res.json({ charge: t.charge });
});

// El punto de cobro asocia lo que leyó con su cobro
r.post('/charges/:code/tap', async (req, res) => {
  const c = await findCharge(req.params.code);
  if (c.merchant_id !== req.user.id) throw new HttpError(403, 'Ese cobro no es tuyo');
  if (STATUS_MSG[chargeStatus(c)]) throw new HttpError(409, STATUS_MSG[chargeStatus(c)]);
  const now = Date.now();
  const token = String(req.body.token || '');
  const gone = () => new HttpError(410, 'Ese código venció o ya se usó. Pedile al cliente que genere otro.');
  const t = await db.prepare('SELECT user_id FROM taps WHERE token = ? AND charge IS NULL AND expires_at >= ?').get(token, now);
  if (!t) throw gone();
  if (t.user_id === req.user.id) throw new HttpError(400, 'Es tu propia tarjeta: tiene que pagar otra persona');
  // El vencimiento se extiende para que el celular se entere
  const upd = await db.prepare('UPDATE taps SET charge = ?, expires_at = ? WHERE token = ? AND charge IS NULL').run(c.code, now + TAP_TTL, token);
  if (upd.changes !== 1) throw gone();
  res.json({ ok: true });
});

export default r;
