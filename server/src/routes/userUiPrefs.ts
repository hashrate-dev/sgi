import { Router, type Request, type Response } from "express";
import { db } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { ensureUserUiPrefsTable } from "../lib/ensureUserUiPrefs.js";
import { rowKeysToLowercase } from "../lib/pgRowLowercase.js";
import { carteraUnlockIsValid } from "../lib/carteraUnlock.js";

const CARTERA_PREF_KEY = "mercado_cartera";

async function refuseLockedCartera(req: Request, res: Response, key: string): Promise<boolean> {
  if (key !== CARTERA_PREF_KEY) return false;
  const ok = await carteraUnlockIsValid(req, req.user!.id);
  if (ok) return false;
  res.setHeader("Cache-Control", "no-store");
  res.status(403).json({
    error: {
      code: "CARTERA_LOCKED",
      message: "Confirmá tu contraseña para ver Mi cartera.",
    },
  });
  return true;
}

export const userUiPrefsRouter = Router();

const KEY_RE = /^[a-z][a-z0-9_-]{1,40}$/;
const MAX_BODY = 350_000;

function parseBodyJson(raw: unknown): unknown {
  if (raw == null) return null;
  if (typeof raw === "object") return raw;
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function carteraOps(prefs: unknown): Array<{ id?: unknown }> {
  if (!prefs || typeof prefs !== "object") return [];
  const ops = (prefs as { ops?: unknown }).ops;
  return Array.isArray(ops) ? (ops as Array<{ id?: unknown }>) : [];
}

userUiPrefsRouter.get("/me/ui-prefs/:key", requireAuth, async (req, res, next) => {
  try {
    const key = String(req.params.key ?? "");
    if (!KEY_RE.test(key)) {
      res.status(400).json({ error: { message: "Clave inválida" } });
      return;
    }
    if (await refuseLockedCartera(req, res, key)) return;
    await ensureUserUiPrefsTable();
    const row = (await db
      .prepare("SELECT body_json FROM sgi_user_ui_prefs WHERE user_id = ? AND pref_key = ?")
      .get(req.user!.id, key)) as Record<string, unknown> | undefined;
    const n = row ? rowKeysToLowercase(row) : null;
    res.setHeader("Cache-Control", "no-store");
    res.json({ prefs: n ? parseBodyJson(n.body_json) : null });
  } catch (e) {
    next(e);
  }
});

userUiPrefsRouter.put("/me/ui-prefs/:key", requireAuth, async (req, res, next) => {
  try {
    const key = String(req.params.key ?? "");
    if (!KEY_RE.test(key)) {
      res.status(400).json({ error: { message: "Clave inválida" } });
      return;
    }
    if (await refuseLockedCartera(req, res, key)) return;
    const prefs = (req.body as { prefs?: unknown } | null)?.prefs ?? req.body;
    if (prefs == null || typeof prefs !== "object") {
      res.status(400).json({ error: { message: "Preferencias inválidas" } });
      return;
    }
    await ensureUserUiPrefsTable();
    if (key === "mercado_cartera" && (prefs as { confirmReplace?: unknown }).confirmReplace !== true) {
      const storedRow = (await db
        .prepare("SELECT body_json FROM sgi_user_ui_prefs WHERE user_id = ? AND pref_key = ?")
        .get(req.user!.id, key)) as Record<string, unknown> | undefined;
      const stored = storedRow ? parseBodyJson(rowKeysToLowercase(storedRow).body_json) : null;
      const previous = carteraOps(stored);
      const incoming = carteraOps(prefs);
      const incomingIds = new Set(incoming.map((o) => String(o.id ?? "")));
      const dropped = previous.filter((o) => o.id != null && !incomingIds.has(String(o.id))).length;
      if (previous.length > 0 && dropped > 15) {
        res.status(409).json({
          error: {
            message: "La cartera guardada tiene más operaciones. Recargá la página antes de guardar, para no perder monedas ni grupos.",
          },
        });
        return;
      }
    }
    if (prefs && typeof prefs === "object" && "confirmReplace" in prefs) {
      delete (prefs as { confirmReplace?: unknown }).confirmReplace;
    }
    const body = JSON.stringify(prefs);
    if (body.length > MAX_BODY) {
      res.status(413).json({ error: { message: "Preferencias demasiado grandes" } });
      return;
    }
    const isPg = (db as { isPostgres?: boolean }).isPostgres === true;
    if (isPg) {
      await db
        .prepare(
          `INSERT INTO sgi_user_ui_prefs (user_id, pref_key, body_json, updated_at)
           VALUES (?, ?, ?, NOW())
           ON CONFLICT (user_id, pref_key)
           DO UPDATE SET body_json = EXCLUDED.body_json, updated_at = NOW()`
        )
        .run(req.user!.id, key, body);
    } else {
      await db
        .prepare(
          `INSERT INTO sgi_user_ui_prefs (user_id, pref_key, body_json, updated_at)
           VALUES (?, ?, ?, datetime('now'))
           ON CONFLICT(user_id, pref_key)
           DO UPDATE SET body_json = excluded.body_json, updated_at = datetime('now')`
        )
        .run(req.user!.id, key, body);
    }
    res.setHeader("Cache-Control", "no-store");
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});
