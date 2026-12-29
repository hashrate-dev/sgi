import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hashpay-test-'));
const { default: app } = await import('../server/app.js');
const { db } = await import('../server/db.js');

let server, base;
before(() => new Promise((r) => { server = app.listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${server.address().port}/api`; r(); }); }));
after(() => server.close());

function client() {
  let cookie = '';
  const call = async (method, url, body, headers = {}) => {
    const res = await fetch(base + url, {
      method,
      headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, data: await res.json(), setCookie: set };
  };
  return { get: (u) => call('GET', u), post: (u, b = {}, h) => call('POST', u, b, h), cookie: () => cookie, use: (c) => { cookie = c; } };
}

const PW = 'Prueba12345';
const register = async (name, email) => {
  const c = client();
  const r = await c.post('/auth/register', { name, email, password: PW });
  assert.equal(r.status, 201);
  return Object.assign(c, { user: r.data.user, setCookie: r.setCookie });
};
const balance = async (c) => (await c.get('/wallet')).data.balanceUsdt;

test('cuentas, sesiones y transferencias', async () => {
  const ana = await register('Ana Prueba', 'ana@example.com');
  const beto = await register('Beto Prueba', 'beto@example.com');
  assert.match(ana.setCookie, /HttpOnly/);
  assert.match(ana.setCookie, /SameSite=Lax/);
  const row = await db.prepare('SELECT password_hash FROM users WHERE id = ?').get(ana.user.id);
  assert.match(row.password_hash, /^scrypt\$/);

  const w = (await ana.get('/wallet')).data;
  assert.equal(w.demo, true);
  assert.match(w.wallets[0].address, /^TDEMo/);

  assert.equal((await ana.post('/wallet/deposit-demo', { amount: 100 })).status, 201);
  assert.equal((await ana.get('/wallet/recipient?q=' + beto.user.uid)).data.name, 'Beto');
  assert.equal((await ana.get('/wallet/recipient?q=' + encodeURIComponent(' BETO@example.com '))).data.uid, beto.user.uid);
  assert.equal((await ana.post('/wallet/send', { to: String(beto.user.uid), amount: 30 })).status, 201);
  assert.equal((await ana.post('/wallet/send', { to: 'beto@example.com', amount: 20 })).status, 201);
  assert.equal(await balance(ana), 50);
  assert.equal(await balance(beto), 50);
  assert.equal((await beto.get('/notifications')).data.notifications.length, 2);

  // Envíos simultáneos: nunca se gasta más que el saldo
  const results = await Promise.all(Array.from({ length: 5 }, () => ana.post('/wallet/send', { to: 'beto@example.com', amount: 20 })));
  assert.equal(results.filter((r) => r.status === 201).length, 2);
  assert.equal(await balance(ana), 10);
  assert.equal(await balance(beto), 90);

  // Pago con tarjeta virtual
  assert.equal((await beto.post('/pay/card', { pin: '4821', password: PW })).status, 201);
  const paid = await beto.post('/pay/direct', { to: 'ana@example.com', amount: 5, pin: '4821', key: 'a'.repeat(32) });
  assert.equal(paid.status, 201, JSON.stringify(paid.data));
  assert.equal(await balance(ana), 15);

  // Cerrar sesión invalida el token
  const old = ana.cookie();
  await ana.post('/auth/logout');
  ana.use(old);
  assert.equal((await ana.get('/auth/me')).status, 401);
});

test('límites y origen', async () => {
  const c = client();
  assert.equal((await c.post('/auth/login', { email: 'x@example.com', password: PW }, { origin: 'https://evil.example' })).status, 403);
  const codes = [];
  for (let i = 0; i < 6; i++) codes.push((await c.post('/auth/login', { email: 'nadie@example.com', password: 'mal12345' })).status);
  assert.deepEqual(codes, [401, 401, 401, 401, 401, 429]);
});
