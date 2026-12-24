import { Router } from "express";
import crypto from "node:crypto";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  type RegistrationResponseJSON,
  type WebAuthnCredential,
} from "@simplewebauthn/server";
import { z } from "zod";
import { db } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { loginRateLimit } from "../middleware/authRateLimit.js";
import { ensureWebAuthnTables } from "../lib/ensureWebAuthn.js";
import { resolveWebAuthnRp } from "../lib/webauthnRp.js";
import { issueUserSession } from "../lib/issueClienteSession.js";
import { fetchUserRowForLogin, fetchUserRowForSessionById } from "../lib/dbUserColumnFallback.js";
import { isMarketplaceClienteEmailVerified } from "../lib/marketplaceAccountVerification.js";
import { rowKeysToLowercase } from "../lib/pgRowLowercase.js";

const webauthnRouter = Router();
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const MAX_CREDENTIALS = 8;
const RP_NAME = "Hashrate Space";

type CredentialRow = {
  id: number;
  user_id: number;
  credential_id: string;
  public_key: string;
  counter: number;
  transports: string | null;
};

function asInt(value: unknown): number {
  const n = typeof value === "number" ? value : Number(String(value ?? "").trim());
  return Number.isFinite(n) ? n : 0;
}

function parseTransports(raw: string | null | undefined): AuthenticatorTransportFuture[] | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return undefined;
    return parsed.filter((item): item is AuthenticatorTransportFuture => typeof item === "string");
  } catch {
    return undefined;
  }
}

function publicKeyFromStore(raw: string): WebAuthnCredential["publicKey"] {
  return new Uint8Array(Buffer.from(raw, "base64")) as WebAuthnCredential["publicKey"];
}

function publicKeyToStore(key: Uint8Array): string {
  return Buffer.from(key).toString("base64");
}

async function purgeExpiredChallenges(): Promise<void> {
  await db.prepare("DELETE FROM webauthn_challenges WHERE expires_at < ?").run(new Date().toISOString());
}

async function saveChallenge(args: {
  userId: number | null;
  challenge: string;
  purpose: "register" | "login";
}): Promise<string> {
  await purgeExpiredChallenges();
  const id = crypto.randomBytes(24).toString("hex");
  const expires = new Date(Date.now() + CHALLENGE_TTL_MS).toISOString();
  await db
    .prepare(
      "INSERT INTO webauthn_challenges (id, user_id, challenge, purpose, expires_at) VALUES (?, ?, ?, ?, ?)"
    )
    .run(id, args.userId, args.challenge, args.purpose, expires);
  return id;
}

async function takeChallenge(
  id: string,
  purpose: "register" | "login",
  userId: number | null
): Promise<string | null> {
  const raw = (await db
    .prepare("SELECT id, user_id, challenge, purpose, expires_at FROM webauthn_challenges WHERE id = ?")
    .get(id)) as Record<string, unknown> | undefined;
  await db.prepare("DELETE FROM webauthn_challenges WHERE id = ?").run(id);
  if (!raw) return null;
  const row = rowKeysToLowercase(raw) as Record<string, unknown>;
  if (String(row.purpose ?? "") !== purpose) return null;
  const expires = Date.parse(String(row.expires_at ?? ""));
  if (!Number.isFinite(expires) || expires < Date.now()) return null;
  const storedUser = row.user_id == null || row.user_id === "" ? null : asInt(row.user_id);
  if (purpose === "register" && storedUser !== userId) return null;
  const challenge = String(row.challenge ?? "");
  return challenge || null;
}

async function listCredentials(userId: number): Promise<CredentialRow[]> {
  const rows = (await db
    .prepare(
      "SELECT id, user_id, credential_id, public_key, counter, transports FROM webauthn_credentials WHERE user_id = ? ORDER BY id ASC"
    )
    .all(userId)) as Record<string, unknown>[];
  return rows.map((raw) => {
    const row = rowKeysToLowercase(raw) as Record<string, unknown>;
    return {
      id: asInt(row.id),
      user_id: asInt(row.user_id),
      credential_id: String(row.credential_id ?? ""),
      public_key: String(row.public_key ?? ""),
      counter: asInt(row.counter),
      transports: row.transports == null ? null : String(row.transports),
    };
  });
}

async function findCredential(credentialId: string): Promise<CredentialRow | undefined> {
  const raw = (await db
    .prepare(
      "SELECT id, user_id, credential_id, public_key, counter, transports FROM webauthn_credentials WHERE credential_id = ?"
    )
    .get(credentialId)) as Record<string, unknown> | undefined;
  if (!raw) return undefined;
  const row = rowKeysToLowercase(raw) as Record<string, unknown>;
  return {
    id: asInt(row.id),
    user_id: asInt(row.user_id),
    credential_id: String(row.credential_id ?? ""),
    public_key: String(row.public_key ?? ""),
    counter: asInt(row.counter),
    transports: row.transports == null ? null : String(row.transports),
  };
}

function canUseBiometric(role: string | undefined): boolean {
  return Boolean(role);
}

webauthnRouter.get("/auth/webauthn/status", requireAuth, async (req, res) => {
  if (!canUseBiometric(req.user?.role)) {
    return res.json({ enrolled: false, count: 0 });
  }
  try {
    await ensureWebAuthnTables();
    const creds = await listCredentials(req.user!.id);
    return res.json({ enrolled: creds.length > 0, count: creds.length });
  } catch (e) {
    console.error("webauthn status:", e);
    return res.status(500).json({ error: { message: "No se pudo consultar el acceso con la cara." } });
  }
});

webauthnRouter.post("/auth/webauthn/register/options", requireAuth, async (req, res) => {
  if (!canUseBiometric(req.user?.role)) {
    return res.status(403).json({ error: { message: "Iniciá sesión para activar el acceso con la cara." } });
  }
  const rp = resolveWebAuthnRp(req);
  if (!rp) {
    return res.status(400).json({
      error: { message: "Abrí el sitio en https://hashrate.space o en http://localhost para activar el acceso con la cara." },
    });
  }
  try {
    await ensureWebAuthnTables();
    const existing = await listCredentials(req.user!.id);
    if (existing.length >= MAX_CREDENTIALS) {
      return res.status(400).json({
        error: { message: "Ya hay varios dispositivos con acceso por cara. Entrá con la contraseña si este equipo no está activado." },
      });
    }
    const email = req.user!.email || req.user!.username;
    const options = await generateRegistrationOptions({
      rpName: RP_NAME,
      rpID: rp.rpID,
      userName: email,
      userDisplayName: email,
      userID: new TextEncoder().encode(`hrs-user-${req.user!.id}`),
      attestationType: "none",
      excludeCredentials: existing.map((cred) => ({
        id: cred.credential_id,
        transports: parseTransports(cred.transports),
      })),
      authenticatorSelection: {
        authenticatorAttachment: "platform",
        residentKey: "required",
        requireResidentKey: true,
        userVerification: "required",
      },
      preferredAuthenticatorType: "localDevice",
    });
    const challengeId = await saveChallenge({
      userId: req.user!.id,
      challenge: options.challenge,
      purpose: "register",
    });
    return res.json({ challengeId, options });
  } catch (e) {
    console.error("webauthn register options:", e);
    return res.status(500).json({ error: { message: "No se pudo preparar el acceso con la cara." } });
  }
});

const RegisterVerifySchema = z.object({
  challengeId: z.string().min(8).max(80),
  response: z.unknown(),
});

webauthnRouter.post("/auth/webauthn/register/verify", requireAuth, async (req, res) => {
  if (!canUseBiometric(req.user?.role)) {
    return res.status(403).json({ error: { message: "Iniciá sesión para activar el acceso con la cara." } });
  }
  const parsed = RegisterVerifySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { message: "No se pudo confirmar el acceso con la cara." } });
  }
  const rp = resolveWebAuthnRp(req);
  if (!rp) {
    return res.status(400).json({ error: { message: "Origen no válido para activar el acceso con la cara." } });
  }
  try {
    await ensureWebAuthnTables();
    const expectedChallenge = await takeChallenge(parsed.data.challengeId, "register", req.user!.id);
    if (!expectedChallenge) {
      return res.status(400).json({ error: { message: "La activación venció. Probá de nuevo." } });
    }
    const verification = await verifyRegistrationResponse({
      response: parsed.data.response as RegistrationResponseJSON,
      expectedChallenge,
      expectedOrigin: rp.origins,
      expectedRPID: rp.rpID,
      requireUserVerification: true,
    });
    if (!verification.verified || !verification.registrationInfo) {
      return res.status(400).json({ error: { message: "No se pudo confirmar el desbloqueo del dispositivo." } });
    }
    const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
    const existing = await findCredential(credential.id);
    if (existing && existing.user_id !== req.user!.id) {
      return res.status(409).json({ error: { message: "Ese acceso ya está asociado a otra cuenta." } });
    }
    if (!existing) {
      const count = (await listCredentials(req.user!.id)).length;
      if (count >= MAX_CREDENTIALS) {
        return res.status(400).json({ error: { message: "Llegaste al máximo de dispositivos con acceso por cara." } });
      }
      await db
        .prepare(
          `INSERT INTO webauthn_credentials
            (user_id, credential_id, public_key, counter, transports, device_type, backed_up)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          req.user!.id,
          credential.id,
          publicKeyToStore(credential.publicKey),
          credential.counter,
          JSON.stringify(credential.transports ?? []),
          credentialDeviceType,
          credentialBackedUp ? 1 : 0
        );
    }
    return res.json({ ok: true });
  } catch (e) {
    console.error("webauthn register verify:", e);
    return res.status(400).json({ error: { message: "No se pudo activar el acceso con la cara. Probá de nuevo." } });
  }
});

const LoginOptionsSchema = z.object({
  email: z.string().max(200).optional(),
});

webauthnRouter.post("/auth/webauthn/login/available", loginRateLimit, async (req, res) => {
  const parsed = LoginOptionsSchema.safeParse(req.body ?? {});
  const email = parsed.success ? parsed.data.email?.trim().toLowerCase() ?? "" : "";
  if (!email) return res.json({ available: false });
  try {
    await ensureWebAuthnTables();
    const fetched = await fetchUserRowForLogin(email);
    const role = fetched ? String(fetched.role ?? "") : "";
    const userId = fetched ? asInt(fetched.id) : 0;
    if (!role || userId < 1) return res.json({ available: false });
    const creds = await listCredentials(userId);
    return res.json({ available: creds.length > 0 });
  } catch (e) {
    console.error("webauthn login available:", e);
    return res.json({ available: false });
  }
});

webauthnRouter.post("/auth/webauthn/disable", requireAuth, async (req, res) => {
  if (!canUseBiometric(req.user?.role)) {
    return res.status(403).json({ error: { message: "Iniciá sesión para desactivar el acceso con la cara." } });
  }
  try {
    await ensureWebAuthnTables();
    await db.prepare("DELETE FROM webauthn_credentials WHERE user_id = ?").run(req.user!.id);
    return res.json({ ok: true, enrolled: false, count: 0 });
  } catch (e) {
    console.error("webauthn disable:", e);
    return res.status(500).json({ error: { message: "No se pudo desactivar el acceso con la cara." } });
  }
});

webauthnRouter.post("/auth/webauthn/login/options", loginRateLimit, async (req, res) => {
  const parsed = LoginOptionsSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: { message: "No se pudo iniciar el acceso con la cara." } });
  }
  const rp = resolveWebAuthnRp(req);
  if (!rp) {
    return res.status(400).json({
      error: { message: "Abrí el sitio en https://hashrate.space o en http://localhost para entrar con la cara." },
    });
  }
  const email = parsed.data.email?.trim().toLowerCase() ?? "";
  try {
    await ensureWebAuthnTables();
    let allowCredentials: { id: string; transports?: AuthenticatorTransportFuture[] }[] | undefined;
    if (email) {
      const fetched = await fetchUserRowForLogin(email);
      const role = fetched ? String(fetched.role ?? "") : "";
      const userId = fetched ? asInt(fetched.id) : 0;
      const creds = role && userId > 0 ? await listCredentials(userId) : [];
      if (creds.length === 0) {
        return res.status(400).json({
          error: {
            code: "WEBAUTHN_NOT_ENROLLED",
            message: "Esta cuenta todavía no tiene acceso con la cara. Entrá con tu contraseña y activalo en Configuración.",
          },
        });
      }
      allowCredentials = creds.map((cred) => ({
        id: cred.credential_id,
        transports: parseTransports(cred.transports),
      }));
    }
    const options = await generateAuthenticationOptions({
      rpID: rp.rpID,
      allowCredentials,
      userVerification: "required",
    });
    const challengeId = await saveChallenge({
      userId: null,
      challenge: options.challenge,
      purpose: "login",
    });
    return res.json({ challengeId, options });
  } catch (e) {
    console.error("webauthn login options:", e);
    return res.status(500).json({ error: { message: "No se pudo iniciar el acceso con la cara." } });
  }
});

const LoginVerifySchema = z.object({
  challengeId: z.string().min(8).max(80),
  response: z.unknown(),
});

webauthnRouter.post("/auth/webauthn/login/verify", loginRateLimit, async (req, res) => {
  const parsed = LoginVerifySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { message: "No se pudo confirmar el acceso con la cara." } });
  }
  const rp = resolveWebAuthnRp(req);
  if (!rp) {
    return res.status(400).json({ error: { message: "Origen no válido para entrar con la cara." } });
  }
  try {
    await ensureWebAuthnTables();
    const expectedChallenge = await takeChallenge(parsed.data.challengeId, "login", null);
    if (!expectedChallenge) {
      return res.status(400).json({ error: { message: "El acceso venció. Probá de nuevo." } });
    }
    const response = parsed.data.response as AuthenticationResponseJSON;
    const credentialId = typeof response?.id === "string" ? response.id : "";
    const stored = credentialId ? await findCredential(credentialId) : undefined;
    if (!stored) {
      return res.status(400).json({
        error: { message: "No reconocimos ese acceso. Entrá con tu contraseña y activá la cara en este dispositivo." },
      });
    }
    const credential: WebAuthnCredential = {
      id: stored.credential_id,
      publicKey: publicKeyFromStore(stored.public_key),
      counter: stored.counter,
      transports: parseTransports(stored.transports),
    };
    const verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin: rp.origins,
      expectedRPID: rp.rpID,
      credential,
      requireUserVerification: true,
    });
    if (!verification.verified) {
      return res.status(400).json({ error: { message: "No se pudo confirmar el acceso con la cara." } });
    }
    await db
      .prepare("UPDATE webauthn_credentials SET counter = ? WHERE id = ?")
      .run(verification.authenticationInfo.newCounter, stored.id);

    const sessionRow = await fetchUserRowForSessionById(stored.user_id);
    const role = sessionRow ? String(sessionRow.role ?? "") : "";
    if (!sessionRow || !role) {
      return res.status(400).json({ error: { message: "No se pudo iniciar la sesión." } });
    }
    if (role === "cliente") {
      const verified = await isMarketplaceClienteEmailVerified(stored.user_id, "cliente");
      if (!verified) {
        return res.status(403).json({
          error: {
            code: "EMAIL_NOT_VERIFIED",
            message:
              "Tu cuenta aún no está activada. Revisá tu correo y hacé clic en el enlace de activación, o solicitá uno nuevo desde la página de acceso.",
          },
        });
      }
    }
    await issueUserSession(req, res, {
      id: stored.user_id,
      username: String(sessionRow.username ?? ""),
      email: sessionRow.email == null ? null : String(sessionRow.email),
      role,
      usuario: sessionRow.usuario == null ? null : String(sessionRow.usuario),
      admin_b_grants_json: sessionRow.admin_b_grants_json == null ? null : String(sessionRow.admin_b_grants_json),
      lector_grants_json: sessionRow.lector_grants_json == null ? null : String(sessionRow.lector_grants_json),
    });
  } catch (e) {
    console.error("webauthn login verify:", e);
    if (!res.headersSent) {
      return res.status(400).json({ error: { message: "No se pudo entrar con la cara. Probá de nuevo o usá tu contraseña." } });
    }
  }
});

export { webauthnRouter };
