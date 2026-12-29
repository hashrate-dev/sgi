import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const IS_PROD = process.env.NODE_ENV === 'production' || !!process.env.VERCEL;
export const DB_URL = process.env.TURSO_DATABASE_URL || '';
export const DB_TOKEN = process.env.TURSO_AUTH_TOKEN || '';
export const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');

// Secreto para cifrar los números de las tarjetas virtuales simuladas.
// En internet sale de APP_SECRET; en local se genera una sola vez en data/secrets.json.
let secrets;
if (IS_PROD) {
  const seed = (process.env.APP_SECRET || '').trim();
  if (seed.length < 32) throw new Error('Falta APP_SECRET (al menos 32 caracteres)');
  if (!DB_URL) throw new Error('Falta TURSO_DATABASE_URL (base de datos en la nube)');
  const derive = (use) => Buffer.from(crypto.hkdfSync('sha256', seed, 'hashpay', use, 32)).toString('hex');
  secrets = { enc: derive('wallet-enc') };
} else {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const file = path.join(DATA_DIR, 'secrets.json');
  if (fs.existsSync(file)) secrets = JSON.parse(fs.readFileSync(file, 'utf8'));
  else fs.writeFileSync(file, JSON.stringify((secrets = { enc: crypto.randomBytes(32).toString('hex') }), null, 2), { mode: 0o600 });
}

export const PORT = Number(process.env.PORT || 4000);
export const WALLET_ENC_KEY = Buffer.from(secrets.enc, 'hex');

// Todo el dinero es simulado: esta versión no se conecta a ninguna blockchain.
export const NETWORK = {
  key: 'demo', id: 'TRC20', token: 'USDT', confirmations: 19, name: 'Demo simulada', testnet: false, contract: '',
  notice: 'DEMO · Dinero y tarjetas simulados · No envíes fondos reales',
  explorer: '', explorerAddress: '',
};

export const FEES = {
  buyPct: 0.025,      // compra con tarjeta
  sellPct: 0.015,     // venta a tarjeta
  withdrawUsdt: 1,    // retiro simulado
};

export const LIMITS = {
  minUsd: 10, maxUsd: 10000,
  minUsdt: 10, maxUsdt: 10000,
  minWithdraw: 5,
};
