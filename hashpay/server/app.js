import express from 'express';
import cookieParser from 'cookie-parser';
import { IS_PROD } from './config.js';
import authRoutes from './routes/auth.js';
import walletRoutes from './routes/wallet.js';
import tradeRoutes from './routes/trade.js';
import cardRoutes from './routes/cards.js';
import payRoutes from './routes/pay.js';
import notificationRoutes from './routes/notifications.js';
import { db } from './db.js';
import { apiLimiter } from './auth.js';

const app = express();
app.disable('x-powered-by');
// Detrás del proxy del hosting: así req.ip es la del visitante y los límites funcionan
if (IS_PROD) app.set('trust proxy', Number(process.env.TRUST_PROXY || 1));
app.get('/api/healthz', (req, res, next) => { db.prepare('SELECT 1').get().then(() => res.json({ ok: true }), next); });
if (IS_PROD) app.use((req, res, next) => {
  if (req.get('x-forwarded-proto') === 'http') return res.redirect(308, `https://${req.get('host')}${req.originalUrl}`);
  res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
});
app.use(express.json({ limit: '20kb' }));
app.use(cookieParser());
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'" });
  next();
});

app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  req.body ??= {};
  // Los cambios solo se aceptan desde el mismo sitio
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const origin = req.get('origin');
    let same = true;
    if (origin) { try { same = new URL(origin).host === req.get('host'); } catch { same = false; } }
    if (!same || req.get('sec-fetch-site') === 'cross-site') return res.status(403).json({ error: 'Origen no permitido' });
  }
  next();
});
app.use('/api', apiLimiter);
app.use('/api/auth', authRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/cards', cardRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/pay', payRoutes);
app.use('/api', tradeRoutes);
app.use('/api', (req, res) => res.status(404).json({ error: 'No encontrado' }));

export const onError = (err, req, res, next) => {
  if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') return res.status(err.status).json({ error: 'Pedido inválido' });
  if (!err.status) console.error(err);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Error interno' });
};

app.use('/api', onError);

export default app;
