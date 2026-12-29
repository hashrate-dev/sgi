import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const IS_PROD = process.env.NODE_ENV === 'production' || !!process.env.VERCEL;
export const DB_URL = process.env.TURSO_DATABASE_URL || '';
export const DB_TOKEN = process.env.TURSO_AUTH_TOKEN || '';
export const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');

// Secretos: cifrado de las llaves de las wallets de prueba y llave de la hot wallet.
// En internet salen de APP_SECRET (si cambia, no se pueden abrir las wallets); en local se generan en data/secrets.json.
let secrets;
if (IS_PROD) {
  const seed = (process.env.APP_SECRET || '').trim();
  if (seed.length < 32) throw new Error('Falta APP_SECRET (al menos 32 caracteres)');
  if (!DB_URL) throw new Error('Falta TURSO_DATABASE_URL (base de datos en la nube)');
  const derive = (use) => Buffer.from(crypto.hkdfSync('sha256', seed, 'hashpay', use, 32)).toString('hex');
  secrets = { enc: derive('wallet-enc'), hot: derive('hot-wallet') };
} else {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const file = path.join(DATA_DIR, 'secrets.json');
  const rnd = () => crypto.randomBytes(32).toString('hex');
  secrets = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  if (!secrets.enc || !secrets.hot) {
    secrets = { enc: secrets.enc || rnd(), hot: secrets.hot || rnd() };
    fs.writeFileSync(file, JSON.stringify(secrets, null, 2), { mode: 0o600 });
  }
}

export const PORT = Number(process.env.PORT || 4000);
export const WALLET_ENC_KEY = Buffer.from(secrets.enc, 'hex');
export const HOT_WALLET_KEY = (process.env.HOT_WALLET_PRIVATE_KEY || secrets.hot).trim().replace(/^0x/, '');
if (!/^[0-9a-fA-F]{64}$/.test(HOT_WALLET_KEY)) throw new Error('HOT_WALLET_PRIVATE_KEY inválida');
export const TRONGRID_API_KEY = process.env.TRONGRID_API_KEY || '';

// Solo red de prueba Nile. La red principal no está disponible en esta versión.
if (process.env.TRON_NETWORK && process.env.TRON_NETWORK !== 'nile') throw new Error('Hashpay solo funciona en la red de prueba Nile');
export const NILE_GENESIS = '0000000000000000d698d4192c56cb6be724a558448e2684802de4d6cd8690dc';
export const NETWORK = Object.freeze({
  key: 'nile', id: 'TRC20', token: 'USDT', confirmations: 19, name: 'TRON Nile Testnet', testnet: true,
  fullHost: 'https://nile.trongrid.io',
  contract: 'TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf',
  explorer: 'https://nile.tronscan.org/#/transaction/',
  explorerAddress: 'https://nile.tronscan.org/#/address/',
  faucet: 'https://nileex.io/join/getJoinPage',
});

export const FEES = {
  buyPct: 0.025,      // compra con tarjeta
  sellPct: 0.015,     // venta a tarjeta
  withdrawUsdt: 0,    // el retiro mueve exactamente el monto descontado
};

export const LIMITS = {
  minUsd: 10, maxUsd: 10000,
  minUsdt: 10, maxUsdt: 10000,
  minWithdraw: 5,
  maxDemoDeposit: 100,
};
