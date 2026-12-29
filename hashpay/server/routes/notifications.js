import { asyncRouter } from '../router.js';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';

const r = asyncRouter();
r.use(requireAuth);

// USDT recibidos que el usuario todavía no vio (envíos internos y depósitos on-chain; no los de prueba)
r.get('/', async (req, res) => {
  const seen = (await db.prepare('SELECT notified_tx_id FROM users WHERE id = ?').get(req.user.id)).notified_tx_id || 0;
  const rows = await db.prepare(
    `SELECT t.id, t.usdt_micro, t.network, t.tx_hash, t.created_at, c.name AS cp_name, c.uid AS cp_uid
     FROM transactions t LEFT JOIN users c ON c.id = t.counterparty_id
     WHERE t.user_id = ? AND t.id > ? AND t.type = 'deposit' AND t.status = 'completed'
       AND (t.network IN ('INTERNAL', 'CARD') OR (t.tx_hash IS NOT NULL AND t.op_id IS NULL))
     ORDER BY t.id LIMIT 20`
  ).all(req.user.id, seen);
  res.json({
    notifications: rows.map((t) => ({
      id: t.id,
      usdt: t.usdt_micro / 1e6,
      internal: t.network === 'INTERNAL',
      charge: t.network === 'CARD',
      from: t.cp_name ? { name: t.cp_name.split(' ')[0], uid: t.cp_uid } : null,
      txHash: t.tx_hash,
      createdAt: t.created_at + 'Z',
    })),
  });
});

r.post('/ack', async (req, res) => {
  const upTo = Number(req.body.upTo) || 0;
  await db.prepare('UPDATE users SET notified_tx_id = MAX(COALESCE(notified_tx_id, 0), ?) WHERE id = ?').run(upTo, req.user.id);
  res.json({ ok: true });
});

export default r;
