import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.NODE_ENV = 'test';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hashpay-test-'));
const { default: app } = await import('../server/app.js');
const { db } = await import('../server/db.js');
const chain = await import('../server/chain.js');
const { isAddress, generateTronWallet } = await import('../server/crypto.js');
const { fakeChain } = await import('./fake-chain.js');
const net = fakeChain(chain.HOT_ADDRESS);
chain.useChain(net);

// Procesa la cola hasta que no quede nada pendiente
async function settle() {
  for (let i = 0; i < 40; i++) {
    await chain.syncOps();
    if (!(await db.prepare("SELECT 1 FROM chain_ops WHERE status IN ('queued','broadcast')").get())) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error('La cola no se vació');
}
const addr = async (c) => (await c.get('/wallet')).data.wallets[0].address;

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
  assert.equal(w.network.key, 'nile');
  assert.ok(isAddress(w.wallets[0].address));
  assert.equal(w.wallets[0].enc_private_key, undefined);

  const dep = await ana.post('/wallet/deposit-demo', { amount: 5 });
  assert.equal(dep.status, 201);
  assert.match(dep.data.txHash, /^[0-9a-f]{64}$/);
  await settle();
  assert.equal(dep.data.amount, 1000);
  assert.equal(await balance(ana), 1000);
  assert.equal((await ana.get('/notifications')).data.notifications.length, 0);
  assert.equal((await ana.get('/wallet/recipient?q=' + beto.user.uid)).data.name, 'Beto');
  assert.equal((await ana.get('/wallet/recipient?q=' + encodeURIComponent(' BETO@example.com '))).data.uid, beto.user.uid);
  assert.equal((await ana.post('/wallet/send', { to: String(beto.user.uid), amount: 300 })).status, 201);
  assert.equal((await ana.post('/wallet/send', { to: 'beto@example.com', amount: 200 })).status, 201);
  await settle();
  assert.equal(await balance(ana), 500);
  assert.equal(await balance(beto), 500);
  assert.equal((await beto.get('/notifications')).data.notifications.length, 2);

  // Envíos simultáneos: nunca se gasta más que el saldo
  const results = await Promise.all(Array.from({ length: 5 }, () => ana.post('/wallet/send', { to: 'beto@example.com', amount: 200 })));
  assert.equal(results.filter((r) => r.status === 201).length, 2);
  await settle();
  assert.equal(await balance(ana), 100);
  assert.equal(await balance(beto), 900);

  // Pago con tarjeta virtual
  assert.equal((await beto.post('/pay/card', { pin: '4821', password: PW })).status, 201);
  const paid = await beto.post('/pay/direct', { to: 'ana@example.com', amount: 5, pin: '4821', key: 'a'.repeat(32) });
  assert.equal(paid.status, 201, JSON.stringify(paid.data));
  await settle();
  assert.equal(await balance(ana), 105);
  assert.match((await beto.get('/pay/charges/' + paid.data.charge.code)).data.charge.txHash, /^[0-9a-f]{64}$/);

  // Cada movimiento tiene su transacción en la red y el saldo coincide con la wallet
  const hist = (await ana.get('/transactions')).data.transactions;
  assert.ok(hist.every((t) => t.status === 'completed' && net.txs.has(t.txHash)));
  const a = await addr(ana);
  assert.equal(await net.usdt(a), 105e6);
  assert.ok(await net.trx(a) > 0);

  // Un depósito externo se acredita una sola vez; los movimientos propios no se duplican
  const ext = net.external(a, 7e6);
  for (let i = 0; i < 2; i++) { await db.prepare('DELETE FROM locks WHERE key LIKE ?').run('deposits|%'); await chain.syncDeposits(ana.user.id); }
  assert.equal(await balance(ana), 112);
  assert.ok((await ana.get('/transactions')).data.transactions.some((t) => t.txHash === ext));

  // Retiro a una wallet externa
  const out = generateTronWallet().address;
  assert.equal((await ana.post('/wallet/withdraw', { address: out, amount: 10 })).status, 201);
  await settle();
  assert.equal(await net.usdt(out), 10e6);
  assert.equal(await balance(ana), 102);

  // Si la red rechaza, se devuelve el saldo
  net.reject = true;
  assert.equal((await ana.post('/wallet/send', { to: 'beto@example.com', amount: 2 })).status, 201);
  await settle();
  net.reject = false;
  assert.equal(await balance(ana), 102);
  assert.equal(await balance(beto), 895);
  assert.equal((await ana.get('/transactions')).data.transactions[0].status, 'failed');

  // Cerrar sesión invalida el token
  const old = ana.cookie();
  await ana.post('/auth/logout');
  ana.use(old);
  assert.equal((await ana.get('/auth/me')).status, 401);
});

test('solo red de prueba', async () => {
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync(process.execPath, ['-e', "import('./server/config.js')"], { env: { ...process.env, TRON_NETWORK: 'mainnet' }, encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Nile/);
  const c = await register('Cami Prueba', 'cami@example.com');
  net.trxMap.set(chain.HOT_ADDRESS, 0);
  assert.equal((await c.post('/wallet/deposit-demo')).status, 503);
  net.trxMap.set(chain.HOT_ADDRESS, 1e12);

  const card = await c.post('/cards', { password: PW, consent: true, brand: 'visa', last4: '4242', expMonth: 12, expYear: 2099, holder: 'Cami Prueba' });
  assert.equal(card.status, 201, JSON.stringify(card.data));
  const cardId = (await c.get('/cards')).data.cards[0].id;
  const buy = await c.post('/buy', { amount: 50, cardId });
  assert.equal(buy.status, 201, JSON.stringify(buy.data));
  await settle();
  assert.equal(await balance(c), buy.data.usdt);
  const sell = await c.post('/sell', { amount: 20, cardId });
  assert.equal(sell.status, 201, JSON.stringify(sell.data));
  await settle();
  assert.equal(await net.usdt(await addr(c)), Math.round((await balance(c)) * 1e6));
  assert.ok((await c.get('/transactions')).data.transactions.every((t) => t.txHash && t.status === 'completed'));
});

test('1000 USDT de prueba una vez cada 24 horas', async () => {
  const d = await register('Dani Prueba', 'dani@example.com');
  assert.equal((await d.get('/wallet')).data.nextClaimAt, null);

  // Un pedido fallido no consume el turno
  net.reject = true;
  assert.equal((await d.post('/wallet/deposit-demo')).status, 201);
  await settle();
  net.reject = false;
  assert.equal((await d.get('/wallet')).data.nextClaimAt, null);

  const out = await Promise.all(Array.from({ length: 3 }, () => d.post('/wallet/deposit-demo')));
  assert.deepEqual(out.map((x) => x.status).sort(), [201, 429, 429]);
  await settle();
  assert.equal(await balance(d), 1000);
  const next = (await d.get('/wallet')).data.nextClaimAt;
  assert.ok(next > Date.now() + 23.9 * 3600_000 && next <= Date.now() + 24 * 3600_000);
  assert.equal((await d.post('/wallet/deposit-demo')).status, 429);

  await db.prepare('UPDATE chain_ops SET created_at = created_at - ? WHERE credit_user = ?').run(24 * 3600_000, d.user.id);
  assert.equal((await d.post('/wallet/deposit-demo')).status, 201);
  await settle();
  assert.equal(await balance(d), 2000);
});

test('el TRX de la propia wallet paga las comisiones', async () => {
  const e = await register('Eva Prueba', 'eva@example.com');
  const f = await register('Fede Prueba', 'fede@example.com');
  const ea = await addr(e);
  net.external(ea, 100e6);
  await db.prepare('DELETE FROM locks WHERE key LIKE ?').run('deposits|%');
  await chain.syncDeposits(e.user.id);
  net.trxMap.set(chain.HOT_ADDRESS, 0);
  const none = await e.post('/wallet/send', { to: 'fede@example.com', amount: 1 });
  assert.equal(none.status, 503);
  assert.match(none.data.error, /Faltan TRX/);
  net.trxMap.set(ea, 1000e6);
  assert.equal((await e.get('/wallet/network')).data.wallet.trx, 1000);
  assert.equal((await e.post('/wallet/send', { to: 'fede@example.com', amount: 1 })).status, 201);
  await settle();
  assert.equal(await balance(f), 1);
  assert.equal((await e.post('/wallet/withdraw', { address: generateTronWallet().address, amount: 5 })).status, 201);
  await settle();
  assert.equal(await balance(e), 94);
  net.trxMap.set(chain.HOT_ADDRESS, 1e12);
});

test('límites y origen', async () => {
  const c = client();
  assert.equal((await c.post('/auth/login', { email: 'x@example.com', password: PW }, { origin: 'https://evil.example' })).status, 403);
  const codes = [];
  for (let i = 0; i < 6; i++) codes.push((await c.post('/auth/login', { email: 'nadie@example.com', password: 'mal12345' })).status);
  assert.deepEqual(codes, [401, 401, 401, 401, 401, 429]);
});
