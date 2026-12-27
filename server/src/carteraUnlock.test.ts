import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import bcrypt from "bcryptjs";
import { createApp } from "./app.js";
import { db, initDb } from "./db.js";

const EMAIL = "cartera-lock@local.test";
const PASSWORD = "clave-de-sesion";

type Json = { status: number; body: Record<string, unknown> };

async function listen(app: ReturnType<typeof createApp>): Promise<{ base: string; close: () => Promise<void> }> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("sin puerto");
  return {
    base: `http://127.0.0.1:${addr.port}`,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

async function api(
  base: string,
  path: string,
  opts: { method?: string; token?: string; unlock?: string; body?: unknown } = {}
): Promise<Json> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.unlock) headers["X-HRS-Cartera-Unlock"] = opts.unlock;
  const res = await fetch(base + path, {
    method: opts.method ?? "GET",
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const text = await res.text();
  let body: Record<string, unknown> = {};
  if (text) {
    try {
      body = JSON.parse(text) as Record<string, unknown>;
    } catch {
      body = { raw: text };
    }
  }
  return { status: res.status, body };
}

test("Mi cartera queda bloqueada hasta revalidar la contraseña de la sesión", async (t) => {
  await initDb();
  const hash = bcrypt.hashSync(PASSWORD, 4);
  const existing = (await db.prepare("SELECT id FROM users WHERE username = ?").get(EMAIL)) as { id: number } | undefined;
  if (!existing) {
    await db
      .prepare("INSERT INTO users (username, email, password_hash, role) VALUES (?, ?, ?, ?)")
      .run(EMAIL, EMAIL, hash, "admin_a");
  } else {
    await db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hash, existing.id);
  }

  const app = createApp();
  const srv = await listen(app);
  t.after(() => srv.close());

  const login = await api(srv.base, "/api/auth/login", {
    method: "POST",
    body: { username: EMAIL, password: PASSWORD },
  });
  assert.equal(login.status, 200);
  const token = String(login.body.token ?? "");
  assert.ok(token.length > 10);

  const { ensureUserUiPrefsTable } = await import("./lib/ensureUserUiPrefs.js");
  await ensureUserUiPrefsTable();
  const userIdRow = (await db.prepare("SELECT id FROM users WHERE username = ?").get(EMAIL)) as { id: number };
  await db
    .prepare(
      `INSERT INTO sgi_user_ui_prefs (user_id, pref_key, body_json, updated_at)
       VALUES (?, 'mercado_cartera', ?, datetime('now'))
       ON CONFLICT(user_id, pref_key)
       DO UPDATE SET body_json = excluded.body_json`
    )
    .run(userIdRow.id, JSON.stringify({ ops: [{ id: "op1", coin: "BTC", qty: 1.25, usd: 80000 }], coin: "BTC" }));

  const locked = await api(srv.base, "/api/me/ui-prefs/mercado_cartera", { token });
  assert.equal(locked.status, 403);
  assert.equal((locked.body.error as { code?: string } | undefined)?.code, "CARTERA_LOCKED");
  assert.equal(JSON.stringify(locked.body).includes("80000"), false);
  assert.equal(JSON.stringify(locked.body).includes("1.25"), false);

  const other = await api(srv.base, "/api/me/ui-prefs/mercado_alertas", { token });
  assert.equal(other.status, 200);

  const putLocked = await api(srv.base, "/api/me/ui-prefs/mercado_cartera", {
    method: "PUT",
    token,
    body: { prefs: { ops: [] } },
  });
  assert.equal(putLocked.status, 403);

  const wrong = await api(srv.base, "/api/auth/cartera-unlock", {
    method: "POST",
    token,
    body: { password: "no-es-la-clave" },
  });
  assert.equal(wrong.status, 401);
  assert.equal(JSON.stringify(wrong.body).includes(PASSWORD), false);

  const stillLocked = await api(srv.base, "/api/me/ui-prefs/mercado_cartera", { token });
  assert.equal(stillLocked.status, 403);

  const unlocked = await api(srv.base, "/api/auth/cartera-unlock", {
    method: "POST",
    token,
    body: { password: PASSWORD },
  });
  assert.equal(unlocked.status, 200);
  const unlockToken = String(unlocked.body.unlockToken ?? "");
  assert.ok(unlockToken.length > 10);
  assert.equal(JSON.stringify(unlocked.body).includes(PASSWORD), false);

  const open = await api(srv.base, "/api/me/ui-prefs/mercado_cartera", { token, unlock: unlockToken });
  assert.equal(open.status, 200);
  const prefs = open.body.prefs as { ops?: Array<{ usd?: number }> } | null;
  assert.equal(prefs?.ops?.[0]?.usd, 80000);

  const noHeader = await api(srv.base, "/api/me/ui-prefs/mercado_cartera", { token });
  assert.equal(noHeader.status, 403);

  const lock = await api(srv.base, "/api/auth/cartera-lock", { method: "POST", token });
  assert.equal(lock.status, 200);
  const afterLock = await api(srv.base, "/api/me/ui-prefs/mercado_cartera", { token, unlock: unlockToken });
  assert.equal(afterLock.status, 403);
});
