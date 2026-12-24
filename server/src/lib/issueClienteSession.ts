import type { Request, Response } from "express";
import jwt from "jsonwebtoken";
import { db } from "../db.js";
import { env } from "../config/env.js";
import { getTiendaPhonesForUserId } from "./tiendaClientContact.js";
import { appendAuthCookie } from "./authSessionCookie.js";
import type { AuthUser } from "../middleware/auth.js";
import { parseAdminBGrantsJson } from "./adminBPermissions.js";
import { parseLectorGrantsJson } from "./lectorPermissions.js";
import { lectorHasKryptexPoolAssigned } from "./kryptexLectorPool.js";

const JWT_SECRET = env.JWT_SECRET;

export type SessionUserRow = {
  id: number;
  username: string;
  email?: string | null;
  role: string;
  usuario?: string | null;
  admin_b_grants_json?: string | null;
  lector_grants_json?: string | null;
};

export type ClienteSessionRow = SessionUserRow;

/** Emite la misma sesión que el login con contraseña. */
export async function issueUserSession(req: Request, res: Response, row: SessionUserRow): Promise<void> {
  const userId = typeof row.id === "number" ? row.id : Number(String(row.id).trim());
  if (!Number.isFinite(userId) || userId < 1) {
    res.status(500).json({ error: { message: "Id de usuario inválido en la base de datos." } });
    return;
  }
  const { celular, telefono } = await getTiendaPhonesForUserId(userId);
  const role = row.role as AuthUser["role"];
  const adminGrants =
    role === "admin_b" || role === "operador"
      ? parseAdminBGrantsJson(typeof row.admin_b_grants_json === "string" ? row.admin_b_grants_json : null)
      : undefined;
  const lectorGrants =
    role === "lector" ? parseLectorGrantsJson(typeof row.lector_grants_json === "string" ? row.lector_grants_json : null) : undefined;
  const kryptexAsignado =
    role === "lector"
      ? lectorHasKryptexPoolAssigned({
          usuario: row.usuario,
          username: row.username,
          email: row.email ?? row.username,
        })
      : undefined;
  const user: AuthUser = {
    id: userId,
    username: row.username,
    email: row.email ?? row.username,
    role,
    usuario: row.usuario ?? undefined,
    ...(adminGrants !== undefined ? { admin_b_grants: adminGrants } : {}),
    ...(lectorGrants !== undefined ? { lector_grants: lectorGrants, kryptex_asignado: kryptexAsignado } : {}),
    celular,
    telefono,
  };
  const token = jwt.sign({ sub: row.username, userId }, JWT_SECRET, { expiresIn: "7d" });
  appendAuthCookie(res, token);
  const ip = (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() || req.socket?.remoteAddress || "";
  const userAgent = (req.headers["user-agent"] as string) || "";
  try {
    await db
      .prepare("INSERT INTO user_activity (user_id, event, ip_address, user_agent) VALUES (?, 'login', ?, ?)")
      .run(userId, ip, userAgent);
  } catch (e) {
    console.error("user_activity webauthn login insert:", e);
  }
  if (env.NODE_ENV === "production") {
    res.json({ user });
    return;
  }
  res.json({ token, user });
}

/** Emite la misma sesión que el login con contraseña, solo para cuentas cliente. */
export async function issueClienteSession(req: Request, res: Response, row: ClienteSessionRow): Promise<void> {
  await issueUserSession(req, res, { ...row, role: "cliente" });
}
