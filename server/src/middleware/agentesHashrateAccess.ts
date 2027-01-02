import type { NextFunction, Request, Response } from "express";
import { grantsIncludeScreen } from "../lib/sgiScreenGrants.js";

const SCREEN = "ga-agentes-hashrate";

/** Misma sesión del SGI que el resto de Gestión Administrativa, con permiso de esta pantalla. */
export function requireAgentesHashrateAccess(req: Request, res: Response, next: NextFunction): void {
  const u = req.user;
  if (!u) {
    res.status(401).json({ error: { message: "No autenticado", code: "session_expired" } });
    return;
  }
  if (u.role === "cliente") {
    res.status(403).json({ error: { message: "Sin permiso para esta acción", code: "sin_permiso" } });
    return;
  }
  if (u.role === "admin_a") {
    next();
    return;
  }
  const grants = u.role === "lector" ? u.lector_grants : u.admin_b_grants;
  if (u.role === "admin_b" || u.role === "operador") {
    if (grants == null || grantsIncludeScreen(grants, SCREEN)) {
      next();
      return;
    }
  }
  if (u.role === "lector" && grantsIncludeScreen(grants ?? [], SCREEN)) {
    next();
    return;
  }
  res.status(403).json({
    error: { message: "Tu usuario no tiene permiso para usar la oficina de agentes.", code: "sin_permiso" },
  });
}
