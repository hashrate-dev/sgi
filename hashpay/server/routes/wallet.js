import { asyncRouter } from '../router.js';
import { db, transaction, getBalance, custodialWallet, addBalance, HttpError } from '../db.js';
import { requireAuth, userLimit } from '../auth.js';
import { isAddress } from '../crypto.js';
import { NETWORK, FEES, LIMITS } from '../config.js';
import { getPrice } from '../market.js';
import { HOT_ADDRESS, background, ensureFees, ensureLiquidity, trxOf, hotWalletStatus, kick, queueOp, syncDeposits, syncOps } from '../chain.js';

const r = asyncRouter();
r.use(requireAuth);

const listWallets = async (userId) =>
  await db.prepare('SELECT id, network, address, type, label, created_at FROM wallets WHERE user_id = ? ORDER BY id').all(userId);

const CLAIM_COOLDOWN = 24 * 3600_000;
// Cuándo puede volver a pedir USDT de prueba. Un pedido que falló no cuenta.
async function nextClaimAt(userId) {
  const { at } = await db.prepare(
    `SELECT MAX(o.created_at) AS at FROM chain_ops o JOIN transactions t ON t.op_id = o.id
     WHERE t.user_id = ? AND t.type = 'deposit' AND o.from_user IS NULL AND o.status != 'failed'`
  ).get(userId);
  const next = (at || 0) + CLAIM_COOLDOWN;
  return next > Date.now() ? next : null;
}
async function checkClaim(userId) {
  const next = await nextClaimAt(userId);
  if (!next) return;
  const h = Math.ceil((next - Date.now()) / 3600_000);
  throw new HttpError(429, `Ya pediste tus USDT de prueba de hoy. Podés volver a pedir en ${h} h.`);
}

r.get('/', async (req, res) => {
  background(syncOps());
  background(syncDeposits(req.user.id));
  res.json({
    balanceUsdt: await getBalance(req.user.id) / 1e6,
    wallets: await listWallets(req.user.id),
    network: NETWORK,
    fees: FEES,
    limits: LIMITS,
    demo: true,
    treasury: HOT_ADDRESS,
    nextClaimAt: await nextClaimAt(req.user.id),
    pending: (await db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE user_id = ? AND status IN ('pending','broadcast')").get(req.user.id)).n,
  });
});

// Activos soportados (orden fijo: el color de cada activo en el gráfico sigue este orden)
const ASSETS = [{ symbol: 'USDT', name: 'Tether USD', network: 'TRC20', decimals: 6, price: () => getPrice() }];

// Portafolio: disponible + en proceso (retiros en curso, ya descontados del saldo), valor en USD y % del total
r.get('/assets', async (req, res) => {
  const available = await getBalance(req.user.id);
  const { m: pending } = await db.prepare(
    "SELECT COALESCE(SUM(usdt_micro + fee_usdt_micro), 0) AS m FROM transactions WHERE user_id = ? AND type IN ('withdraw','sell') AND status IN ('pending','sending','broadcast','review')"
  ).get(req.user.id);
  const rows = ASSETS.map((a, slot) => {
    const avail = available / 1e6, inProc = pending / 1e6, total = avail + inProc;
    const price = a.price();
    return { symbol: a.symbol, name: a.name, network: a.network, slot, available: avail, inProcess: inProc, total, price, usd: total * price };
  });
  const totalUsd = rows.reduce((s, x) => s + x.usd, 0);
  res.json({
    totalUsd,
    assets: rows.map((x) => ({ ...x, pct: totalUsd > 0 ? (x.usd / totalUsd) * 100 : 0 })),
  });
});

r.post('/link', userLimit('link', 10), async (req, res) => {
  const address = String(req.body.address || '').trim();
  const label = String(req.body.label || 'Mi wallet').trim().slice(0, 40) || 'Mi wallet';
  if (!isAddress(address)) throw new HttpError(400, 'Dirección TRON (TRC20) inválida');
  if ((await listWallets(req.user.id)).length >= 10) throw new HttpError(400, 'Llegaste al máximo de wallets vinculadas');
  try {
    await db.prepare("INSERT INTO wallets (user_id, address, type, label) VALUES (?, ?, 'external', ?)").run(req.user.id, address, label);
  } catch {
    throw new HttpError(409, 'Esa wallet ya está vinculada');
  }
  res.status(201).json({ wallets: await listWallets(req.user.id) });
});

r.delete('/:id', async (req, res) => {
  const out = await db.prepare("DELETE FROM wallets WHERE id = ? AND user_id = ? AND type = 'external'").run(Number(req.params.id), req.user.id);
  if (!out.changes) throw new HttpError(404, 'Wallet no encontrada');
  res.json({ wallets: await listWallets(req.user.id) });
});

const findInternal = async (address) =>
  await db.prepare(
    "SELECT w.user_id, u.uid, u.name, u.email FROM wallets w JOIN users u ON u.id = w.user_id WHERE w.address = ? AND w.type = 'custodial'"
  ).get(address);

const maskEmail = (e) => { const [u, d] = e.split('@'); return u.slice(0, 2) + '***@' + d; };

// Busca destinatario por email, ID de cuenta (UID) o dirección de depósito Hashpay
export async function findRecipient(raw) {
  const q = String(raw || '').trim();
  if (!q) return null;
  const base = "SELECT u.id AS user_id, u.uid, u.name, u.email FROM users u";
  if (q.includes('@')) return await db.prepare(base + ' WHERE u.email = ?').get(q.toLowerCase());
  if (/^\d{9}$/.test(q)) return await db.prepare(base + ' WHERE u.uid = ?').get(Number(q));
  if (isAddress(q)) return await findInternal(q);
  return null;
}

const publicRecipient = (u) => ({ uid: u.uid, name: u.name.split(' ')[0], email: maskEmail(u.email) });

// Envío entre usuarios: transferencia TRC20 en Nile de una wallet a la otra, sin comisión
async function internalTransfer(fromId, toId, amountMicro, memo = null) {
  if (await getBalance(fromId) < amountMicro) throw new HttpError(400, 'Saldo insuficiente');
  await ensureFees(fromId, { toUser: toId }, amountMicro);
  const { id, op } = await transaction(async () => {
    await addBalance(fromId, -amountMicro);
    const op = await queueOp({ fromUser: fromId, toUser: toId, micro: amountMicro });
    const ins = db.prepare(
      `INSERT INTO transactions (user_id, type, status, usdt_micro, fee_usdt_micro, network, address, counterparty_id, memo, op_id)
       VALUES (?, ?, 'pending', ?, 0, 'INTERNAL', ?, ?, ?, ?)`
    );
    await ins.run(toId, 'deposit', amountMicro, op.from, fromId, memo, op.id);
    return { id: (await ins.run(fromId, 'withdraw', amountMicro, op.to, toId, memo, op.id)).lastInsertRowid, op };
  });
  return { id, ...await kick(op.id) };
}

const lookupLimit = userLimit('lookup', 60);
const moveLimit = userLimit('move', 30);

r.get('/recipient', lookupLimit, async (req, res) => {
  const u = await findRecipient(req.query.q);
  if (!u) throw new HttpError(404, 'No existe ninguna cuenta Hashpay con ese email o ID');
  if (u.user_id === req.user.id) throw new HttpError(400, 'No podés enviarte a vos mismo');
  res.json(publicRecipient(u));
});

r.post('/send', moveLimit, async (req, res) => {
  const amount = Number(req.body.amount);
  if (!Number.isFinite(amount) || amount < 0.01) throw new HttpError(400, 'Monto mínimo: 0.01 USDT');
  if (amount > LIMITS.maxUsdt) throw new HttpError(400, `Monto máximo: ${LIMITS.maxUsdt} USDT`);
  const u = await findRecipient(req.body.to);
  if (!u) throw new HttpError(404, 'No existe ninguna cuenta Hashpay con ese email o ID');
  if (u.user_id === req.user.id) throw new HttpError(400, 'No podés enviarte a vos mismo');
  const memo = String(req.body.memo || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 80) || null;
  const out = await internalTransfer(req.user.id, u.user_id, Math.round(amount * 1e6), memo);
  res.status(201).json({ ...out, to: publicRecipient(u), amount, balanceUsdt: await getBalance(req.user.id) / 1e6 });
});

// Consulta si una dirección pertenece a un usuario Hashpay (para mostrar "transferencia interna")
r.get('/lookup', lookupLimit, async (req, res) => {
  const address = String(req.query.address || '').trim();
  if (!isAddress(address)) throw new HttpError(400, 'Dirección inválida');
  const u = await findInternal(address);
  if (!u) return res.json({ internal: false });
  if (u.user_id === req.user.id) return res.json({ internal: true, self: true });
  res.json({ internal: true, name: u.name.split(' ')[0], email: maskEmail(u.email) });
});

// Retiro on-chain desde la wallet del usuario
r.post('/withdraw', moveLimit, async (req, res) => {
  const address = String(req.body.address || '').trim();
  const amount = Number(req.body.amount);
  if (!isAddress(address)) throw new HttpError(400, 'Dirección TRON (TRC20) inválida');
  if (!Number.isFinite(amount) || amount < LIMITS.minWithdraw)
    throw new HttpError(400, `Mínimo de retiro: ${LIMITS.minWithdraw} USDT`);
  if (amount > LIMITS.maxUsdt) throw new HttpError(400, `Monto máximo: ${LIMITS.maxUsdt} USDT`);
  const own = await db.prepare("SELECT 1 FROM wallets WHERE user_id = ? AND address = ? AND type = 'custodial'").get(req.user.id, address);
  if (own) throw new HttpError(400, 'No podés retirar a tu propia wallet Hashpay');

  const amountMicro = Math.round(amount * 1e6);

  // Destino = wallet de otro usuario Hashpay -> envío entre usuarios
  const recipient = await findInternal(address);
  if (recipient) {
    const out = await internalTransfer(req.user.id, recipient.user_id, amountMicro);
    return res.status(201).json({ ...out, internal: true, balanceUsdt: await getBalance(req.user.id) / 1e6 });
  }
  if (address === NETWORK.contract) throw new HttpError(400, 'No podés retirar al contrato del token');
  if (await getBalance(req.user.id) < amountMicro) throw new HttpError(400, 'Saldo insuficiente');
  await ensureFees(req.user.id, { toAddress: address }, amountMicro);

  const { id, op } = await transaction(async () => {
    await addBalance(req.user.id, -amountMicro);
    const op = await queueOp({ fromUser: req.user.id, toAddress: address, micro: amountMicro });
    const { lastInsertRowid } = await db.prepare(
      `INSERT INTO transactions (user_id, type, status, usdt_micro, fee_usdt_micro, network, address, op_id)
       VALUES (?, 'withdraw', 'pending', ?, 0, ?, ?, ?)`
    ).run(req.user.id, amountMicro, NETWORK.id, address, op.id);
    return { id: lastInsertRowid, op };
  });
  res.status(201).json({ id, ...await kick(op.id), balanceUsdt: await getBalance(req.user.id) / 1e6 });
});

// USDT de prueba enviados desde la tesorería de Hashpay en Nile: monto fijo, una vez cada 24 horas
r.post('/deposit-demo', userLimit('deposit', 10), async (req, res) => {
  const micro = LIMITS.dailyClaim * 1e6;
  await checkClaim(req.user.id);
  await ensureLiquidity(micro);
  const { id, op } = await transaction(async () => {
    await checkClaim(req.user.id);
    const op = await queueOp({ toUser: req.user.id, micro });
    const { lastInsertRowid } = await db.prepare(
      `INSERT INTO transactions (user_id, type, status, usdt_micro, network, address, op_id)
       VALUES (?, 'deposit', 'pending', ?, ?, ?, ?)`
    ).run(req.user.id, micro, NETWORK.id, op.from, op.id);
    return { id: lastInsertRowid, op };
  });
  res.status(201).json({ id, amount: LIMITS.dailyClaim, ...await kick(op.id), balanceUsdt: await getBalance(req.user.id) / 1e6 });
});

r.get('/network', lookupLimit, async (req, res) => {
  const mine = (await custodialWallet(req.user.id)).address;
  const [hot, trx] = await Promise.all([
    hotWalletStatus().catch(() => ({ address: HOT_ADDRESS, trx: null, usdt: null })),
    trxOf(mine).catch(() => null),
  ]);
  res.json({ network: NETWORK, hot, wallet: { address: mine, trx } });
});

export default r;
