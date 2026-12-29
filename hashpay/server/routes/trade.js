import { asyncRouter } from '../router.js';
import { db, transaction, getBalance, addBalance, HttpError } from '../db.js';
import { requireAuth, userLimit } from '../auth.js';
import { quoteBuy, quoteSell, quoteToJson } from '../quote.js';
import { getMarket } from '../market.js';
import { HOT_ADDRESS, background, ensureFees, ensureLiquidity, kick, queueOp, syncOps } from '../chain.js';

const r = asyncRouter();

r.get('/market', async (req, res) => res.json(getMarket()));

r.use(requireAuth);

r.post('/quote', async (req, res) => {
  const q = req.body.side === 'sell' ? quoteSell(req.body.amount) : quoteBuy(req.body.amount);
  res.json(quoteToJson(q));
});

const getCard = async (userId, cardId) => {
  const card = await db.prepare('SELECT * FROM cards WHERE id = ? AND user_id = ?').get(Number(cardId), userId);
  if (!card) throw new HttpError(400, 'Seleccioná una tarjeta válida');
  const now = new Date();
  if (card.exp_year < now.getFullYear() || (card.exp_year === now.getFullYear() && card.exp_month < now.getMonth() + 1))
    throw new HttpError(400, 'La tarjeta seleccionada está vencida');
  return card;
};

const insertTx = db.prepare(
  `INSERT INTO transactions (user_id, type, status, usd_cents, usdt_micro, fee_usd_cents, price, card_id, card_last4, network, address, op_id)
   VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, 'TRC20', ?, ?)`
);

// USD (tarjeta) -> USDT. Cobro SIMULADO: acá iría el proveedor (Transak/MoonPay/Stripe).
const tradeLimit = userLimit('trade', 30);
r.post('/buy', tradeLimit, async (req, res) => {
  const card = await getCard(req.user.id, req.body.cardId);
  const q = quoteBuy(req.body.amount);
  await ensureLiquidity(q.usdtMicro);
  const { id, op } = await transaction(async () => {
    const op = await queueOp({ toUser: req.user.id, micro: q.usdtMicro });
    return { id: (await insertTx.run(req.user.id, 'buy', q.usdCents, q.usdtMicro, q.feeCents, q.price, card.id, card.last4, op.from, op.id)).lastInsertRowid, op };
  });
  res.status(201).json({ id, ...await kick(op.id), ...quoteToJson(q), balanceUsdt: await getBalance(req.user.id) / 1e6 });
});

// USDT -> USD (a la tarjeta). Payout SIMULADO.
r.post('/sell', tradeLimit, async (req, res) => {
  const card = await getCard(req.user.id, req.body.cardId);
  const q = quoteSell(req.body.amount);
  if (await getBalance(req.user.id) < q.usdtMicro) throw new HttpError(400, 'Saldo insuficiente');
  await ensureFees(req.user.id, { toAddress: HOT_ADDRESS }, q.usdtMicro);
  const { id, op } = await transaction(async () => {
    await addBalance(req.user.id, -q.usdtMicro);
    const op = await queueOp({ fromUser: req.user.id, toAddress: HOT_ADDRESS, micro: q.usdtMicro });
    return { id: (await insertTx.run(req.user.id, 'sell', q.usdCents, q.usdtMicro, q.feeCents, q.price, card.id, card.last4, op.to, op.id)).lastInsertRowid, op };
  });
  res.status(201).json({ id, ...await kick(op.id), ...quoteToJson(q), balanceUsdt: await getBalance(req.user.id) / 1e6 });
});

r.get('/transactions', async (req, res) => {
  background(syncOps());
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  const rows = await db.prepare(
    `SELECT t.*, c.uid AS cp_uid, c.name AS cp_name, c.email AS cp_email FROM transactions t LEFT JOIN users c ON c.id = t.counterparty_id WHERE t.user_id = ? ORDER BY t.id DESC LIMIT ?`
  ).all(req.user.id, limit);
  res.json({
    transactions: rows.map((t) => ({
      id: t.id, type: t.type, status: t.status,
      usd: t.usd_cents != null ? t.usd_cents / 100 : null,
      usdt: t.usdt_micro / 1e6,
      feeUsd: (t.fee_usd_cents || 0) / 100,
      feeUsdt: (t.fee_usdt_micro || 0) / 1e6,
      price: t.price, network: t.network, address: t.address,
      cardLast4: t.card_last4, txHash: t.tx_hash, note: t.note, memo: t.memo,
      counterparty: t.cp_uid ? { uid: t.cp_uid, name: t.cp_name.split(' ')[0], email: t.cp_email.replace(/^(.{2}).*@/, '$1***@') } : null,
      createdAt: t.created_at + 'Z',
    })),
  });
});

export default r;
