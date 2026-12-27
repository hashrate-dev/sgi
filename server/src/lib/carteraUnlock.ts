import crypto from "node:crypto";
import type { Request } from "express";
import { db, dbType } from "../db.js";
import { getAuthTokenFromRequest } from "./authSessionCookie.js";

export const CARTERA_UNLOCK_HEADER = "x-hrs-cartera-unlock";

let ready = false;

async function runSql(sql: string): Promise<void> {
  await db.prepare(sql).run();
}

export async function ensureCarteraUnlockTable(): Promise<void> {
  if (ready) return;
  if (dbType === "supabase") {
    await runSql(`
      CREATE TABLE IF NOT EXISTS sgi_cartera_unlock (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        session_hash TEXT NOT NULL,
        token_hash TEXT NOT NULL,
        unlocked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, session_hash)
      )
    `);
  } else {
    await runSql(`
      CREATE TABLE IF NOT EXISTS sgi_cartera_unlock (
        user_id INTEGER NOT NULL,
        session_hash TEXT NOT NULL,
        token_hash TEXT NOT NULL,
        unlocked_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (user_id, session_hash),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
  }
  ready = true;
}

export function hashSecret(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function sessionHashFromRequest(req: Request): string | null {
  const token = getAuthTokenFromRequest(req);
  if (!token) return null;
  return hashSecret(token);
}

function unlockHeader(req: Request): string {
  const raw = req.headers[CARTERA_UNLOCK_HEADER];
  if (typeof raw === "string") return raw.trim();
  if (Array.isArray(raw) && typeof raw[0] === "string") return raw[0].trim();
  return "";
}

export async function issueCarteraUnlock(userId: number, sessionHash: string): Promise<string> {
  await ensureCarteraUnlockTable();
  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashSecret(token);
  const isPg = (db as { isPostgres?: boolean }).isPostgres === true;
  if (isPg) {
    await db
      .prepare(
        `INSERT INTO sgi_cartera_unlock (user_id, session_hash, token_hash, unlocked_at)
         VALUES (?, ?, ?, NOW())
         ON CONFLICT (user_id, session_hash)
         DO UPDATE SET token_hash = EXCLUDED.token_hash, unlocked_at = NOW()`
      )
      .run(userId, sessionHash, tokenHash);
  } else {
    await db
      .prepare(
        `INSERT INTO sgi_cartera_unlock (user_id, session_hash, token_hash, unlocked_at)
         VALUES (?, ?, ?, datetime('now'))
         ON CONFLICT(user_id, session_hash)
         DO UPDATE SET token_hash = excluded.token_hash, unlocked_at = datetime('now')`
      )
      .run(userId, sessionHash, tokenHash);
  }
  return token;
}

export async function revokeCarteraUnlock(userId: number, sessionHash?: string | null): Promise<void> {
  await ensureCarteraUnlockTable();
  if (sessionHash) {
    await db.prepare("DELETE FROM sgi_cartera_unlock WHERE user_id = ? AND session_hash = ?").run(userId, sessionHash);
    return;
  }
  await db.prepare("DELETE FROM sgi_cartera_unlock WHERE user_id = ?").run(userId);
}

export async function carteraUnlockIsValid(req: Request, userId: number): Promise<boolean> {
  const presented = unlockHeader(req);
  const sessionHash = sessionHashFromRequest(req);
  if (!presented || !sessionHash) return false;
  await ensureCarteraUnlockTable();
  const row = (await db
    .prepare("SELECT token_hash FROM sgi_cartera_unlock WHERE user_id = ? AND session_hash = ?")
    .get(userId, sessionHash)) as { token_hash?: string } | undefined;
  const stored = typeof row?.token_hash === "string" ? row.token_hash : "";
  if (!stored) return false;
  const a = Buffer.from(stored, "hex");
  const b = Buffer.from(hashSecret(presented), "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
