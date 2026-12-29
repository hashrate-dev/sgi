import crypto from 'node:crypto';
import { secp256k1 } from '@noble/curves/secp256k1';
import { keccak_256 } from '@noble/hashes/sha3';
import { sha256 } from '@noble/hashes/sha256';
import { createBase58check } from '@scure/base';
import { WALLET_ENC_KEY } from './config.js';

const b58check = createBase58check(sha256);

export function addressOf(privateKeyHex) {
  const pub = secp256k1.getPublicKey(privateKeyHex, false).slice(1);
  const addr = new Uint8Array(21);
  addr[0] = 0x41;
  addr.set(keccak_256(pub).slice(-20), 1);
  return b58check.encode(addr);
}

// Genera una wallet TRON (llave secp256k1 -> dirección base58 "T...")
export function generateTronWallet() {
  const privateKeyHex = Buffer.from(secp256k1.utils.randomPrivateKey()).toString('hex');
  return { address: addressOf(privateKeyHex), privateKeyHex };
}

export function isAddress(address) {
  if (typeof address !== 'string' || !/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address)) return false;
  try {
    const b = b58check.decode(address);
    return b.length === 21 && b[0] === 0x41;
  } catch {
    return false;
  }
}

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
