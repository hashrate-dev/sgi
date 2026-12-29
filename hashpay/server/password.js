import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
// Parámetros recomendados por OWASP para scrypt
const N = 2 ** 15, R = 8, P = 3, LEN = 32;
const derive = (secret, salt, n, r, p) => scrypt(String(secret), salt, LEN, { N: n, r, p, maxmem: 256 * n * r });

export async function hashSecret(secret) {
  const salt = crypto.randomBytes(16);
  const key = await derive(secret, salt, N, R, P);
  return ['scrypt', N, R, P, salt.toString('hex'), key.toString('hex')].join('$');
}

export async function verifySecret(secret, stored) {
  const [alg, n, r, p, salt, key] = String(stored || '').split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(key, 'hex');
  const actual = await derive(secret ?? '', Buffer.from(salt, 'hex'), +n, +r, +p);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

// Se compara contra esto cuando el email no existe, para que la respuesta tarde lo mismo
let dummy;
export const dummyHash = () => (dummy ??= hashSecret(crypto.randomBytes(16).toString('hex')));
