import crypto from 'node:crypto';
import { WALLET_ENC_KEY } from './config.js';

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

// Dirección de mentira: cualquier billetera real la rechaza, así nadie puede mandarle fondos
export const fakeAddress = () => 'TDEMo' + Array.from({ length: 29 }, () => B58[crypto.randomInt(B58.length)]).join('');

export const isAddress = (address) => typeof address === 'string' && /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address);

export function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', WALLET_ENC_KEY, iv);
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), ct].map((b) => b.toString('hex')).join(':');
}

export function decrypt(payload) {
  const [iv, tag, ct] = payload.split(':').map((h) => Buffer.from(h, 'hex'));
  const d = crypto.createDecipheriv('aes-256-gcm', WALLET_ENC_KEY, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]).toString('utf8');
}
