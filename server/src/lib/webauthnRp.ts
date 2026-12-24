import type { Request } from "express";
import { env } from "../config/env.js";

export type WebAuthnRp = {
  rpID: string;
  origins: string[];
};

function requestOrigin(req: Request): string {
  return String(req.headers.origin || "").trim();
}

/**
 * RP ID y orígenes aceptados. El origen tiene que coincidir con el de la página
 * donde el usuario confirma la cara o el desbloqueo del dispositivo.
 */
export function resolveWebAuthnRp(req: Request): WebAuthnRp | null {
  const origin = requestOrigin(req);
  if (!origin) return null;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  const proto = url.protocol;

  if (host === "hashrate.space" || host === "www.hashrate.space") {
    if (proto !== "https:") return null;
    return {
      rpID: "hashrate.space",
      origins: ["https://hashrate.space", "https://www.hashrate.space"],
    };
  }

  if (host.endsWith(".vercel.app") && proto === "https:") {
    return { rpID: host, origins: [`https://${host}`] };
  }

  if (env.NODE_ENV !== "production" && (host === "localhost" || host === "127.0.0.1")) {
    if (proto !== "http:" && proto !== "https:") return null;
    const port = url.port ? Number.parseInt(url.port, 10) : proto === "https:" ? 443 : 80;
    if (!Number.isFinite(port) || port < 3000 || port > 5999) return null;
    // WebAuthn no acepta 127.0.0.1 como RP ID. En local hay que abrir localhost.
    if (host !== "localhost") return null;
    return {
      rpID: "localhost",
      origins: [origin],
    };
  }

  return null;
}
