/**
 * Vercel Serverless: maneja TODAS las rutas /api/*.
 * Rewrite en vercel.json envía /api/:path* -> /api para que esta función reciba todo.
 * Requiere server/dist copiado a client/server/dist (build:vercel).
 *
 * Los imports del servidor son dinámicos: si el arranque falla, /api/health
 * sigue respondiendo y el resto devuelve el error real en JSON.
 */

let appPromise = null;

function headerValue(req, key) {
  const h = req.headers || {};
  const v = h[key];
  if (typeof v === "string") return v;
  if (Array.isArray(v) && typeof v[0] === "string") return v[0];
  return null;
}

function getPathFromRequest(req) {
  const q = req.query || {};
  const pathParam = typeof q.path === "string" ? q.path : Array.isArray(q.path) ? q.path.join("/") : null;
  if (pathParam) return `/api/${pathParam.replace(/^\/+/, "")}`;
  const rawUrl =
    req.url ??
    req.originalUrl ??
    headerValue(req, "x-vercel-url") ??
    headerValue(req, "x-url") ??
    headerValue(req, "x-invoke-path") ??
    headerValue(req, "x-original-url") ??
    "";
  const path = (String(rawUrl).startsWith("http") ? new URL(rawUrl).pathname : String(rawUrl)).split("?")[0] ?? "";
  return path.startsWith("/") ? path : `/${path}`;
}

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
}

function publicError(err) {
  const raw = err instanceof Error ? err.message : String(err);
  return raw
    .replace(/postgres(ql)?:\/\/[^@\s]+@/gi, "postgres://***@")
    .replace(/(password|secret|token|key)=([^&\s]+)/gi, "$1=***")
    .slice(0, 400);
}

async function getApp() {
  if (!appPromise) {
    appPromise = (async () => {
      const { initDb } = await import("../server/dist/db.js");
      const { createApp } = await import("../server/dist/app.js");
      await initDb();
      return createApp();
    })().catch((err) => {
      appPromise = null;
      throw err;
    });
  }
  return appPromise;
}

export default async function handler(req, res) {
  const path = getPathFromRequest(req);
  const rawUrl =
    req.url ??
    req.originalUrl ??
    headerValue(req, "x-vercel-url") ??
    headerValue(req, "x-url") ??
    headerValue(req, "x-invoke-path") ??
    "";
  const q = String(rawUrl).includes("?") ? "?" + String(rawUrl).split("?")[1] : "";

  if (path === "/api/health" || path.endsWith("/health") || path === "/health") {
    sendJson(res, 200, { ok: true });
    return;
  }

  if (path === "/api/warmup" || path.endsWith("/warmup") || path === "/warmup") {
    try {
      await getApp();
      sendJson(res, 200, { ok: true });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: publicError(e) });
    }
    return;
  }

  if (path === "/api/test-db" || path.endsWith("/test-db") || path === "/test-db") {
    try {
      const { initDb, getDb } = await import("../server/dist/db.js");
      await initDb();
      const row = await getDb().prepare("SELECT 1 as ok").get();
      sendJson(res, 200, { ok: true, db: "connected", row });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: publicError(e) });
    }
    return;
  }

  try {
    const app = await getApp();
    req.url = path + q;
    req.originalUrl = req.originalUrl ?? req.url;
    return app(req, res);
  } catch (e) {
    sendJson(res, 500, { ok: false, error: publicError(e) });
  }
}
