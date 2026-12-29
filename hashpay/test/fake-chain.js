import crypto from 'node:crypto';
import { addressOf } from '../server/crypto.js';
import { NETWORK } from '../server/config.js';

// Red en memoria para las pruebas automáticas
export function fakeChain(hot) {
  const trx = new Map([[hot, 1e12]]), usdt = new Map([[hot, 1e12]]);
  const txs = new Map();
  const log = [];
  const add = (m, a, v) => m.set(a, (m.get(a) || 0) + v);
  const record = (id, from, to, value) => log.push({ transaction_id: id, from, to, value: String(value), type: 'Transfer', token_info: { address: NETWORK.contract }, block_timestamp: Date.now() });
  return {
    trxMap: trx, usdtMap: usdt, txs, log, reject: false,
    trx: async (a) => trx.get(a) || 0,
    usdt: async (a) => usdt.get(a) || 0,
    fee: async () => 2_000_000,
    sendTrx: async (to, sun) => { add(trx, hot, -sun); add(trx, to, sun); },
    sign: async (key, to, micro) => {
      const id = crypto.randomBytes(32).toString('hex');
      return { id, expires: Date.now() + 60_000, raw: { id, from: addressOf(key), to, micro } };
    },
    async broadcast(raw) {
      if (txs.has(raw.id)) return;
      if (this.reject) { txs.set(raw.id, { ok: false, reason: 'REVERT' }); return; }
      add(usdt, raw.from, -raw.micro); add(usdt, raw.to, raw.micro); add(trx, raw.from, -1_000_000);
      txs.set(raw.id, { ok: true });
      record(raw.id, raw.from, raw.to, raw.micro);
    },
    receipt: async (id) => txs.get(id) || null,
    exists: async (id) => txs.has(id),
    incoming: async (a) => log.filter((t) => t.to === a),
    external(to, micro) {
      const id = crypto.randomBytes(32).toString('hex');
      add(usdt, to, micro); record(id, hot, to, micro);
      return id;
    },
  };
}
