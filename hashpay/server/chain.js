// Integración on-chain con TRON Nile (solo red de prueba) vía TronGrid + TronWeb.
// Cada usuario tiene su propia wallet de prueba: todo movimiento de saldo es una transferencia TRC20 real en Nile.
import { waitUntil } from '@vercel/functions';
import { NETWORK, NILE_GENESIS, TRONGRID_API_KEY, HOT_WALLET_KEY } from './config.js';
import { db, transaction, addBalance, getBalance, claim, release, custodialWallet, HttpError } from './db.js';
import { addressOf, decrypt } from './crypto.js';

export const HOT_ADDRESS = addressOf(HOT_WALLET_KEY);
const headers = TRONGRID_API_KEY ? { 'TRON-PRO-API-KEY': TRONGRID_API_KEY } : {};
const FEE_LIMIT_SUN = 60_000_000;
const MIN_HOT_TRX = 5_000_000;
const OPEN = "('queued','broadcast')";

// TronWeb es pesado: se carga recién cuando hace falta
let tron;
const getTron = () => (tron ??= import('tronweb').then(async ({ TronWeb }) => {
  const tw = new TronWeb({ fullHost: NETWORK.fullHost, headers, privateKey: HOT_WALLET_KEY });
  // Si el nodo no es Nile, no se firma ni se transmite nada
  const genesis = await tw.trx.getBlockByNumber(0);
  if (genesis?.blockID !== NILE_GENESIS) throw new Error('El nodo no pertenece a la red de prueba Nile');
  const params = await tw.trx.getChainParameters();
  const energyFee = params.find((p) => p.key === 'getEnergyFee')?.value || 420;
  return { tw, energyFee };
}).catch((e) => { tron = null; throw e; }));

const transferArgs = (to, micro) => [{ type: 'address', value: to }, { type: 'uint256', value: String(micro) }];

const nile = {
  async trx(address) { return (await getTron()).tw.trx.getBalance(address); },
  async usdt(address) {
    const { tw } = await getTron();
    const r = await tw.transactionBuilder.triggerConstantContract(NETWORK.contract, 'balanceOf(address)', {}, [{ type: 'address', value: address }], HOT_ADDRESS);
    if (!r?.constant_result?.[0]) throw new Error('No se pudo leer el saldo USDT');
    return Number(BigInt('0x' + r.constant_result[0]));
  },
  // TRX (en sun) que necesita la wallet para pagar la transferencia
  async fee(from, to, micro) {
    const { tw, energyFee } = await getTron();
    const [est, res] = await Promise.all([
      tw.transactionBuilder.triggerConstantContract(NETWORK.contract, 'transfer(address,uint256)', {}, transferArgs(to, micro), from),
      tw.trx.getAccountResources(from),
    ]);
    if (!est?.result?.result || !est.energy_used) throw new Error('No se pudo estimar la comisión de red');
    const free = Math.max(0, (res.EnergyLimit || 0) - (res.EnergyUsed || 0));
    const energy = Math.ceil(Math.max(0, est.energy_used - free) * 1.25) * energyFee;
    return Math.min(FEE_LIMIT_SUN, energy + 1_000_000);
  },
  async sendTrx(to, sun) {
    const { tw } = await getTron();
    const tx = await tw.transactionBuilder.sendTrx(to, sun, HOT_ADDRESS);
    const signed = await tw.trx.sign(tx, HOT_WALLET_KEY);
    const r = await tw.trx.sendRawTransaction(signed);
    if (!r?.result) throw new Error('No se pudo enviar TRX para comisiones: ' + (r?.code || 'desconocido'));
  },
  async sign(key, to, micro) {
    const { tw } = await getTron();
    const from = addressOf(key);
    const built = await tw.transactionBuilder.triggerSmartContract(NETWORK.contract, 'transfer(address,uint256)', { feeLimit: FEE_LIMIT_SUN }, transferArgs(to, micro), from);
    if (!built?.result?.result || !built.transaction) throw new Error('No se pudo armar la transacción');
    const tx = await tw.trx.sign(built.transaction, key);
    return { id: tx.txID, expires: tx.raw_data.expiration, raw: tx };
  },
  async broadcast(raw) {
    const r = await (await getTron()).tw.trx.sendRawTransaction(raw);
    if (!r?.result && r?.code !== 'DUP_TRANSACTION_ERROR') throw new Error('Transmisión rechazada: ' + (r?.code || 'desconocido'));
  },
  async receipt(id) {
    const info = await (await getTron()).tw.trx.getTransactionInfo(id);
    if (!info?.id) return null;
    return { ok: info.receipt?.result === 'SUCCESS', reason: info.receipt?.result || 'desconocido' };
  },
  async exists(id) {
    try { return !!(await (await getTron()).tw.trx.getTransaction(id))?.txID; } catch (e) {
      if (/not found/i.test(String(e?.message || e))) return false;
      throw e;
    }
  },
  async incoming(address) {
    await getTron();
    const url = `${NETWORK.fullHost}/v1/accounts/${address}/transactions/trc20?only_to=true&only_confirmed=true&limit=200&contract_address=${NETWORK.contract}`;
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error('TronGrid respondió HTTP ' + res.status);
    return (await res.json()).data || [];
  },
};

let net = nile;
// Solo para las pruebas automáticas
export function useChain(fake) {
  if (process.env.NODE_ENV !== 'test') throw new Error('No permitido');
  net = fake;
}

// Sigue trabajando después de responder. En Vercel hay que avisarlo o la función se detiene.
export function background(promise) {
  const p = promise.catch((e) => console.error('[red]', e?.message || e));
  if (process.env.VERCEL) waitUntil(p);
  return p;
}

export async function hotWalletStatus() {
  const [trx, usdt] = await Promise.all([net.trx(HOT_ADDRESS), net.usdt(HOT_ADDRESS)]);
  return { address: HOT_ADDRESS, trx: trx / 1e6, usdt: usdt / 1e6 };
}

const unavailable = (m) => new HttpError(503, m);

// Antes de aceptar un movimiento: la hot wallet tiene que poder pagar comisiones (y los USDT, si los pone ella)
export async function ensureLiquidity(hotMicro = 0) {
  let trx, usdt;
  try {
    [trx, usdt] = await Promise.all([net.trx(HOT_ADDRESS), hotMicro ? net.usdt(HOT_ADDRESS) : 0]);
  } catch (e) {
    console.warn('[red]', e?.message || e);
    throw unavailable('La red de prueba Nile no responde. Probá de nuevo en un momento.');
  }
  if (trx < MIN_HOT_TRX) throw unavailable('La tesorería de prueba de Hashpay no tiene TRX de Nile para pagar comisiones.');
  if (hotMicro) {
    const { m } = await db.prepare(`SELECT COALESCE(SUM(usdt_micro), 0) AS m FROM chain_ops WHERE from_user IS NULL AND status IN ${OPEN}`).get();
    if (usdt - m < hotMicro) throw unavailable('La tesorería de prueba de Hashpay no tiene suficientes USDT de Nile.');
  }
}

// Antes de aceptar un envío desde la wallet de un usuario: la comisión la paga su propio TRX o, si no alcanza, la tesorería
export async function ensureFees(fromUser, { toUser = null, toAddress = null }, micro) {
  if (await getBalance(fromUser) < micro) throw new HttpError(400, 'Saldo insuficiente');
  const from = (await custodialWallet(fromUser)).address;
  const to = toUser ? (await custodialWallet(toUser)).address : toAddress;
  let have, need;
  try {
    have = await net.trx(from);
    need = await net.fee(from, to, micro).catch((e) => { if (have === 0) return 10_000_000; throw e; });
    if (have >= need) return;
    const hot = await net.trx(HOT_ADDRESS);
    if (hot >= need - have + 3_000_000) return;
  } catch (e) {
    console.warn('[red]', e?.message || e);
    throw unavailable('La red de prueba Nile no responde. Probá de nuevo en un momento.');
  }
  throw unavailable(`Faltan TRX de Nile para pagar la comisión de red (unos ${Math.ceil(need / 1e6)} TRX). Pedilos gratis en el faucet de Nile para tu dirección ${from}.`);
}

export const trxOf = async (address) => (await net.trx(address)) / 1e6;

// Encola una transferencia. Llamar dentro de transaction(). fromUser null = hot wallet.
export async function queueOp({ fromUser = null, toUser = null, toAddress = null, micro, chargeId = null }) {
  const from = fromUser ? (await custodialWallet(fromUser)).address : HOT_ADDRESS;
  const to = toUser ? (await custodialWallet(toUser)).address : toAddress;
  const { lastInsertRowid: id } = await db.prepare(
    'INSERT INTO chain_ops (from_user, from_address, to_address, usdt_micro, credit_user, charge_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(fromUser, from, to, micro, toUser, chargeId, Date.now());
  return { id, from, to };
}

async function fail(op, note) {
  await transaction(async () => {
    const r = await db.prepare(`UPDATE chain_ops SET status = 'failed', note = ?, signed_tx = NULL WHERE id = ? AND status IN ${OPEN}`).run(note, op.id);
    if (r.changes !== 1) return;
    await db.prepare("UPDATE transactions SET status = 'failed', note = ? WHERE op_id = ?").run(note, op.id);
    if (op.from_user) await addBalance(op.from_user, op.usdt_micro);
    if (op.charge_id) await db.prepare("UPDATE charges SET status = 'cancelled' WHERE id = ?").run(op.charge_id);
  });
  console.warn(`[red #${op.id}] falló: ${note}`);
}

async function complete(op) {
  await transaction(async () => {
    const r = await db.prepare("UPDATE chain_ops SET status = 'completed', signed_tx = NULL WHERE id = ? AND status = 'broadcast'").run(op.id);
    if (r.changes !== 1) return;
    await db.prepare("UPDATE transactions SET status = 'completed' WHERE op_id = ?").run(op.id);
    if (op.credit_user) await addBalance(op.credit_user, op.usdt_micro);
  });
}

async function send(op) {
  const balance = await net.usdt(op.from_address);
  if (balance < op.usdt_micro) return fail(op, op.from_user ? 'La wallet no tiene saldo suficiente en Nile' : 'Fondos insuficientes en la tesorería de prueba');
  const have = await net.trx(op.from_address);
  // Una wallet sin activar puede no dejar estimar: se le manda TRX primero
  const need = await net.fee(op.from_address, op.to_address, op.usdt_micro).catch((e) => { if (have === 0 && op.from_user) return 10_000_000; throw e; });
  if (have < need) {
    if (!op.from_user) return fail(op, 'La tesorería de prueba no tiene TRX para comisiones');
    if (op.gas_at && Date.now() - op.gas_at < 20_000) return;
    const topUp = need - have + 1_000_000;
    if (await net.trx(HOT_ADDRESS) < topUp + 2_000_000) return fail(op, 'Faltan TRX de Nile para pagar la comisión de red');
    if (op.attempts >= 30) return fail(op, 'No se pudo enviar a la red de prueba');
    await db.prepare('UPDATE chain_ops SET gas_at = ?, attempts = attempts + 10 WHERE id = ?').run(Date.now(), op.id);
    await net.sendTrx(op.from_address, topUp);
    return;
  }
  const key = op.from_user ? decrypt((await custodialWallet(op.from_user)).enc_private_key) : HOT_WALLET_KEY;
  const tx = await net.sign(key, op.to_address, op.usdt_micro);
  // Se guarda firmada antes de transmitir: si algo se corta, se reenvía la misma y nunca se duplica
  const saved = await transaction(async () => {
    const r = await db.prepare("UPDATE chain_ops SET status = 'broadcast', tx_hash = ?, signed_tx = ?, expires_at = ? WHERE id = ? AND status = 'queued'")
      .run(tx.id, JSON.stringify(tx.raw), tx.expires, op.id);
    if (r.changes !== 1) return false;
    await db.prepare("UPDATE transactions SET status = 'broadcast', tx_hash = ?, broadcast_at = datetime('now') WHERE op_id = ?").run(tx.id, op.id);
    return true;
  });
  if (saved) await net.broadcast(tx.raw).catch((e) => console.warn(`[red #${op.id}]`, e?.message || e));
}

async function confirm(op) {
  const rc = await net.receipt(op.tx_hash);
  if (rc) return rc.ok ? complete(op) : fail(op, 'Rechazada en la red: ' + rc.reason);
  const now = Date.now();
  if (now < op.expires_at) return net.broadcast(JSON.parse(op.signed_tx)).catch(() => {});
  if (now > op.expires_at + 120_000 && !(await net.exists(op.tx_hash))) return fail(op, 'La transacción expiró sin incluirse en un bloque');
}

export async function syncOps() {
  const open = await db.prepare(`SELECT 1 FROM chain_ops WHERE status IN ${OPEN} LIMIT 1`).get();
  if (!open || !(await claim('chain', 50_000))) return;
  const start = Date.now();
  try {
    const ops = await db.prepare(`SELECT * FROM chain_ops WHERE status IN ${OPEN} ORDER BY id LIMIT 50`).all();
    const busy = new Set();
    for (const op of ops) {
      if (Date.now() - start > 35_000) break;
      // Una transferencia por wallet a la vez, para no pisar las comisiones
      if (busy.has(op.from_address)) continue;
      busy.add(op.from_address);
      try {
        if (op.status === 'broadcast') await confirm(op);
        else await send(op);
      } catch (e) {
        console.warn(`[red #${op.id}]`, e?.message || e);
        if (op.status === 'queued') {
          await db.prepare('UPDATE chain_ops SET attempts = attempts + 1 WHERE id = ?').run(op.id);
          if (op.attempts >= 30) await fail(op, 'No se pudo enviar a la red de prueba');
        }
      }
    }
  } finally { await release('chain'); }
}

// Arranca el envío y espera unos segundos a que salga, para poder mostrar el enlace enseguida
export async function kick(opId) {
  const run = background(syncOps());
  await Promise.race([run, new Promise((r) => setTimeout(r, 6_000).unref())]);
  const op = await db.prepare('SELECT status, tx_hash FROM chain_ops WHERE id = ?').get(opId);
  return { status: op.status === 'queued' ? 'pending' : op.status, txHash: op.tx_hash || null };
}

// ---------- Depósitos externos ----------
export async function syncDeposits(userId) {
  if (!(await claim('deposits|' + userId, 20_000))) return;
  const w = await custodialWallet(userId);
  if (!w) return;
  const list = await net.incoming(w.address);
  if (!list.length) return;
  const known = new Set((await db.prepare('SELECT tx_hash FROM transactions WHERE user_id = ? AND tx_hash IS NOT NULL').all(userId)).map((t) => t.tx_hash));
  for (const t of list) {
    if (known.has(t.transaction_id) || t.to !== w.address || t.token_info?.address !== NETWORK.contract || t.type !== 'Transfer') continue;
    const micro = Number(t.value);
    if (!Number.isSafeInteger(micro) || micro <= 0) continue;
    const when = new Date(t.block_timestamp).toISOString().slice(0, 19).replace('T', ' ');
    await transaction(async () => {
      // Los movimientos propios de Hashpay ya se acreditan al confirmarse
      if (await db.prepare('SELECT 1 FROM chain_ops WHERE tx_hash = ?').get(t.transaction_id)) return;
      const r = await db.prepare(
        `INSERT OR IGNORE INTO transactions (user_id, type, status, usdt_micro, network, address, tx_hash, created_at)
         VALUES (?, 'deposit', 'completed', ?, 'TRC20', ?, ?, ?)`
      ).run(userId, micro, t.from || w.address, t.transaction_id, when);
      if (r.changes === 1) await addBalance(userId, micro);
    });
  }
}
