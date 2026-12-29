import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import path from 'node:path';
import { DATA_DIR, DB_URL, DB_TOKEN } from './config.js';
import { generateTronWallet, encrypt } from './crypto.js';

// Base SQLite: en internet vive en Turso (libSQL por HTTP); en local es el archivo data/app.db.
const LOCAL = !DB_URL;
const { createClient } = await (LOCAL ? import('@libsql/client') : import('@libsql/client/web'));
const client = createClient(LOCAL
  ? { url: 'file:' + path.join(DATA_DIR, process.env.DB_FILE || 'app.db').replaceAll('\\', '/') }
  : { url: DB_URL, authToken: DB_TOKEN });

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  uid INTEGER,
  notified_tx_id INTEGER DEFAULT 0
);

-- Saldos en enteros: USDT en micro-unidades (6 decimales)
CREATE TABLE IF NOT EXISTS balances (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  usdt_micro INTEGER NOT NULL DEFAULT 0 CHECK (usdt_micro >= 0)
);

-- Sesiones: solo se guarda el hash del token de la cookie
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS wallets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  network TEXT NOT NULL DEFAULT 'TRC20',
  address TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('custodial','external')),
  label TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  enc_private_key TEXT,
  UNIQUE (user_id, address)
);

-- Solo datos no sensibles de la tarjeta (nunca PAN completo ni CVV)
CREATE TABLE IF NOT EXISTS cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  brand TEXT NOT NULL,
  last4 TEXT NOT NULL,
  exp_month INTEGER NOT NULL,
  exp_year INTEGER NOT NULL,
  holder TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  is_default INTEGER NOT NULL DEFAULT 0,
  consent_at TEXT,
  consent_version TEXT
);

CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('buy','sell','withdraw','deposit')),
  status TEXT NOT NULL DEFAULT 'completed',
  usd_cents INTEGER,
  usdt_micro INTEGER NOT NULL,
  fee_usd_cents INTEGER DEFAULT 0,
  fee_usdt_micro INTEGER DEFAULT 0,
  price REAL,
  network TEXT,
  address TEXT,
  card_id INTEGER,
  card_last4 TEXT,
  tx_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  note TEXT,
  broadcast_at TEXT,
  memo TEXT,
  counterparty_id INTEGER,
  op_id INTEGER
);
CREATE INDEX IF NOT EXISTS idx_tx_user ON transactions(user_id, id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_deposit_hash ON transactions(tx_hash) WHERE type = 'deposit' AND tx_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_wallets_address ON wallets(address);
-- Tarjeta de débito virtual (una por usuario). Número cifrado con AES-256-GCM, PIN con scrypt.
CREATE TABLE IF NOT EXISTS virtual_cards (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  enc_number TEXT NOT NULL,
  last4 TEXT NOT NULL,
  exp_month INTEGER NOT NULL,
  exp_year INTEGER NOT NULL,
  holder TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  pin_fails INTEGER NOT NULL DEFAULT 0,
  frozen INTEGER NOT NULL DEFAULT 0,
  limit_tx_micro INTEGER NOT NULL DEFAULT 500000000,
  limit_day_micro INTEGER NOT NULL DEFAULT 1000000000,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Cobros de un solo uso (QR / link / código). Fechas en milisegundos.
CREATE TABLE IF NOT EXISTS charges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  merchant_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  usdt_micro INTEGER NOT NULL,
  concept TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','paid','cancelled')),
  payer_id INTEGER REFERENCES users(id),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  paid_at INTEGER,
  direct_key TEXT
);
CREATE INDEX IF NOT EXISTS idx_charges_merchant ON charges(merchant_id, id DESC);

-- Movimientos en la red de prueba Nile. from_user NULL = hot wallet.
CREATE TABLE IF NOT EXISTS chain_ops (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_user INTEGER,
  from_address TEXT NOT NULL,
  to_address TEXT NOT NULL,
  usdt_micro INTEGER NOT NULL,
  credit_user INTEGER,
  charge_id INTEGER,
  status TEXT NOT NULL DEFAULT 'queued',
  tx_hash TEXT,
  signed_tx TEXT,
  expires_at INTEGER,
  gas_at INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ops_status ON chain_ops(status, id);
CREATE INDEX IF NOT EXISTS idx_ops_charge ON chain_ops(charge_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ops_hash ON chain_ops(tx_hash) WHERE tx_hash IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_uid ON users(uid);
CREATE UNIQUE INDEX IF NOT EXISTS idx_charges_direct ON charges(payer_id, direct_key) WHERE direct_key IS NOT NULL;
-- Intentos recientes (login, altas, contraseñas): compartidos entre todas las instancias
CREATE TABLE IF NOT EXISTS hits (key TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_hits ON hits(key, at);
-- Marca de versión del esquema
CREATE TABLE IF NOT EXISTS locks (key TEXT PRIMARY KEY, at INTEGER NOT NULL);
-- Códigos de un solo uso para pagar acercando el celular
CREATE TABLE IF NOT EXISTS taps (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at INTEGER NOT NULL, charge TEXT);
`;
// Cambiar al modificar SCHEMA: evita revisar todas las tablas en cada arranque
const VERSION = 'schema-nile-1';
async function addColumn(table, col, type) {
  const cols = (await client.execute(`PRAGMA table_info(${table})`)).rows;
  if (cols.some((c) => c.name === col)) return;
  await client.execute(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`).catch((e) => { if (!/duplicate column/i.test(e.message)) throw e; });
}
async function init() {
  const has = await client.execute("SELECT 1 FROM sqlite_master WHERE name = 'locks'");
  if (has.rows.length && (await client.execute({ sql: 'SELECT 1 FROM locks WHERE key = ?', args: [VERSION] })).rows.length) return;
  await client.executeMultiple(SCHEMA);
  await addColumn('wallets', 'enc_private_key', 'TEXT');
  await addColumn('transactions', 'op_id', 'INTEGER');
  await client.execute('CREATE INDEX IF NOT EXISTS idx_tx_op ON transactions(op_id)');
  const tx = await client.transaction('write');
  try {
    const mark = await tx.execute({ sql: 'INSERT OR IGNORE INTO locks (key, at) VALUES (?, ?)', args: [VERSION, Date.now()] });
    const old = mark.rowsAffected ? (await tx.execute("SELECT id FROM wallets WHERE type = 'custodial' AND enc_private_key IS NULL")).rows : [];
    if (old.length) {
      // Las cuentas de la versión simulada pasan a Nile con una wallet real de prueba y saldo en cero
      for (const w of old) {
        const k = generateTronWallet();
        await tx.execute({ sql: 'UPDATE wallets SET address = ?, enc_private_key = ? WHERE id = ?', args: [k.address, encrypt(k.privateKeyHex), w.id] });
      }
      await tx.execute('UPDATE balances SET usdt_micro = 0');
      await tx.execute('DELETE FROM transactions');
      await tx.execute('DELETE FROM charges');
      await tx.execute('DELETE FROM taps');
      await tx.execute('UPDATE users SET notified_tx_id = 0');
    }
    await tx.commit();
  } catch (e) { await tx.rollback().catch(() => {}); throw e; } finally { tx.close(); }
}
let initP;
const ready = () => (initP ??= init().catch((e) => { initP = null; throw e; }));

const store = new AsyncLocalStorage(); // transacción en curso de este pedido
let active = null; // en local hay un solo archivo: mientras una transacción está abierta, el resto espera

async function execute(sql, args) {
  const tx = store.getStore();
  if (tx) return tx.execute({ sql, args });
  await ready();
  while (LOCAL && active) await active;
  return client.execute({ sql, args });
}

export const db = {
  prepare: (sql) => ({
    get: async (...args) => (await execute(sql, args)).rows[0],
    all: async (...args) => (await execute(sql, args)).rows,
    run: async (...args) => {
      const r = await execute(sql, args);
      return { changes: r.rowsAffected, lastInsertRowid: r.lastInsertRowid == null ? null : Number(r.lastInsertRowid) };
    },
  }),
};

// Todo lo que se consulte dentro de fn va en la misma transacción: se guarda completo o no se guarda nada
export async function transaction(fn) {
  for (let attempt = 0; ; attempt++) {
    try { return await runTransaction(fn); } catch (e) {
      // Si otra instancia está escribiendo, se reintenta la operación completa
      if (attempt >= 5 || e.committing || !/SQLITE_BUSY|database is locked/i.test(`${e.code} ${e.message}`)) throw e;
      await new Promise((r) => setTimeout(r, 20 * 2 ** attempt + crypto.randomInt(20)));
    }
  }
}

async function runTransaction(fn) {
  await ready();
  while (LOCAL && active) await active;
  let done;
  if (LOCAL) active = new Promise((r) => { done = () => { active = null; r(); }; });
  try {
    const tx = await client.transaction('write');
    try {
      const out = await store.run(tx, fn);
      await tx.commit().catch((e) => { e.committing = true; throw e; });
      return out;
    } catch (e) {
      await tx.rollback().catch(() => {});
      throw e;
    } finally { tx.close(); }
  } finally { done?.(); }
}

export async function newUid() {
  for (;;) {
    const uid = crypto.randomInt(100000000, 1000000000);
    if (!(await db.prepare('SELECT 1 FROM users WHERE uid = ?').get(uid))) return uid;
  }
}

export const getBalance = async (userId) =>
  (await db.prepare('SELECT usdt_micro FROM balances WHERE user_id = ?').get(userId))?.usdt_micro ?? 0;

export const addBalance = async (userId, deltaMicro) => {
  if (!Number.isSafeInteger(deltaMicro)) throw new HttpError(400, 'Monto inválido');
  const r = await db.prepare(
    'UPDATE balances SET usdt_micro = usdt_micro + ? WHERE user_id = ? AND usdt_micro + ? >= 0'
  ).run(deltaMicro, userId, deltaMicro);
  if (r.changes !== 1) throw new HttpError(400, 'Saldo insuficiente');
};

// Suma un intento si no se pasó del máximo dentro de la ventana. Una sola sentencia: no se puede burlar con pedidos en paralelo.
export async function hit(key, max, windowMs) {
  const now = Date.now();
  if (Math.random() < 0.02) await db.prepare('DELETE FROM hits WHERE at < ?').run(now - 3600_000);
  const r = await db.prepare('INSERT INTO hits (key, at) SELECT ?, ? WHERE (SELECT COUNT(*) FROM hits WHERE key = ? AND at > ?) < ?')
    .run(key, now, key, now - windowMs, max);
  return r.changes === 1;
}
export const clearHits = (key) => db.prepare('DELETE FROM hits WHERE key = ?').run(key);

// Reserva una tarea por un rato: evita que dos instancias hagan lo mismo a la vez
export async function claim(key, ttlMs) {
  const now = Date.now();
  const r = await db.prepare('INSERT INTO locks (key, at) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET at = excluded.at WHERE locks.at < ?')
    .run(key, now, now - ttlMs);
  return r.changes === 1;
}
export const release = (key) => db.prepare('DELETE FROM locks WHERE key = ?').run(key);

export const custodialWallet = (userId) =>
  db.prepare("SELECT address, enc_private_key FROM wallets WHERE user_id = ? AND type = 'custodial'").get(userId);

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
