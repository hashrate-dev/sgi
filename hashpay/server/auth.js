import crypto from 'node:crypto';
import { IS_PROD } from './config.js';
import { db, hit, clearHits, HttpError } from './db.js';

const COOKIE = IS_PROD ? '__Host-hashpay' : 'hashpay_session';
const TTL = 7 * 24 * 3600 * 1000;
const cookieOpts = { httpOnly: true, sameSite: 'lax', secure: IS_PROD, path: '/' };
const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');

// Sesión guardada en la base: la cookie lleva un token aleatorio y la base solo su hash
export async function setSession(req, res, user) {
  await dropSession(req);
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  await db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
  await db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(digest(token), user.id, now + TTL);
  res.cookie(COOKIE, token, { ...cookieOpts, maxAge: TTL });
}

async function dropSession(req) {
  const token = req.cookies[COOKIE];
  if (token) await db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(digest(token));
}

export async function clearSession(req, res) {
  await dropSession(req);
  res.clearCookie(COOKIE, cookieOpts);
}

export async function requireAuth(req, res, next) {
  const token = req.cookies[COOKIE];
  const user = token && await db.prepare(
    `SELECT u.id, u.uid, u.email, u.name, u.created_at FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`
  ).get(digest(token), Date.now());
  if (!user) return res.status(401).json({ error: 'Sesión expirada. Iniciá sesión nuevamente.' });
  req.user = user;
  next();
}

// Límites de intentos
const WINDOW = 15 * 60 * 1000;
const emailOf = (req) => String(req.body?.email || '').trim().toLowerCase().slice(0, 254);

export async function loginLimiter(req, res, next) {
  const email = emailOf(req);
  const key = `login|${req.ip}|${email}`;
  const account = `account|${email}`;
  if (!(await hit('ip|' + req.ip, 40, WINDOW)) || !(await hit(key, 5, WINDOW)) || !(await hit(account, 20, WINDOW)))
    return res.status(429).json({ error: 'Demasiados intentos. Probá en 15 minutos.' });
  req.resetLimiter = async () => { await clearHits(key); await clearHits(account); };
  next();
}
export async function registerLimiter(req, res, next) {
  if (!(await hit('reg|' + req.ip, 10, WINDOW)))
    return res.status(429).json({ error: 'Se crearon muchas cuentas desde esta conexión. Probá en 15 minutos.' });
  next();
}

// Límite por usuario para una acción
export const userLimit = (name, max, windowMs = 60_000) => async (req, res, next) => {
  if (!(await hit(`${name}|${req.user.id}`, max, windowMs))) throw new HttpError(429, 'Demasiadas operaciones seguidas. Esperá un momento.');
  next();
};

// Límite general por conexión. Va en memoria para no escribir en la base en cada consulta;
// las acciones sensibles usan los límites compartidos de arriba.
const seen = new Map();
export function apiLimiter(req, res, next) {
  const now = Date.now();
  if (seen.size > 10_000) for (const [k, v] of seen) if (v.until < now) seen.delete(k);
  let e = seen.get(req.ip);
  if (!e || e.until < now) seen.set(req.ip, (e = { n: 0, until: now + 60_000 }));
  if (++e.n > 600) return res.status(429).json({ error: 'Demasiados pedidos. Esperá un momento.' });
  next();
}
