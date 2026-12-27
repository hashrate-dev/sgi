import { Router, type Request } from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import nodemailer from "nodemailer";
import { z, type ZodError } from "zod";
import { db } from "../db.js";
import { env } from "../config/env.js";
import {
  normalizeResendApiKey,
  resendApiKeyLooksInvalid,
  resendFromCandidates,
} from "../config/resendFrom.js";
import { allocateNextTiendaOnlineClientCode, type TiendaSeqTx } from "../lib/tiendaOnlineClientCode.js";
import { getTiendaPhonesForUserId } from "../lib/tiendaClientContact.js";
import { requireAuth } from "../middleware/auth.js";
import { loginRateLimit, registerClienteRateLimit } from "../middleware/authRateLimit.js";
import type { AuthUser } from "../middleware/auth.js";
import { parseAdminBGrantsJson } from "../lib/adminBPermissions.js";
import { parseLectorGrantsJson } from "../lib/lectorPermissions.js";
import { lectorHasKryptexPoolAssigned } from "../lib/kryptexLectorPool.js";
import { fetchUserRowForLogin } from "../lib/dbUserColumnFallback.js";
import { appendAuthCookie, appendClearAuthCookie } from "../lib/authSessionCookie.js";
import {
  issueCarteraUnlock,
  revokeCarteraUnlock,
  sessionHashFromRequest,
} from "../lib/carteraUnlock.js";
import { recordAuthFailure } from "../lib/authFailureLog.js";
import { resolvePublicAppOrigin } from "../lib/publicAppOrigin.js";
import {
  parseMarketplaceWelcomeLang,
  sendMarketplaceWelcomeEmail,
} from "../lib/marketplaceWelcomeEmail.js";
import {
  sendMarketplaceAccountActivationEmail,
} from "../lib/marketplaceAccountActivationEmail.js";
import {
  createEmailVerificationToken,
  EMAIL_VERIFICATION_TTL_HOURS,
  ensureEmailVerificationStorage,
  findEmailVerificationToken,
  findUnverifiedClienteByEmail,
  hashEmailVerificationToken,
  isMarketplaceClienteEmailVerified,
  markUserEmailVerified,
} from "../lib/marketplaceAccountVerification.js";
const authRouter = Router();

/** Logo solo para el mail de recuperación de contraseña (adjunto inline; Gmail no muestra data: URI). */
const PASSWORD_RESET_LOGO_CID = "hrs-password-reset-logo";
const AUTH_ROUTES_DIR = path.dirname(fileURLToPath(import.meta.url));

function passwordResetLogoPngBuffer(): Buffer | null {
  const serverRoot = path.resolve(AUTH_ROUTES_DIR, "../..");
  const repoRoot = path.resolve(serverRoot, "..");
  const candidates = [
    path.join(serverRoot, "assets", "password-reset-logo.png"),
    path.join(process.cwd(), "server", "assets", "password-reset-logo.png"),
    path.join(repoRoot, "public", "images", "LOGO-HRS-PNG.png"),
  ];
  for (const filePath of candidates) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const buf = fs.readFileSync(filePath);
      if (buf.length >= 32) return buf;
    } catch {
      /* siguiente */
    }
  }
  return null;
}

function passwordResetLogoImgHtml(): string {
  const buf = passwordResetLogoPngBuffer();
  if (buf) {
    return `<img src="cid:${PASSWORD_RESET_LOGO_CID}" alt="Hashrate Space" width="200" height="44" style="display:block;height:44px;width:auto;max-width:200px;border:0" />`;
  }
  return `<img src="https://hashrate.space/images/wp-uploads/hashrate-LOGO.png" alt="Hashrate Space" style="height:44px;width:auto;display:block" />`;
}

function passwordResetLogoResendAttachments():
  | { filename: string; content: string; content_id: string; content_type: string }[]
  | undefined {
  const buf = passwordResetLogoPngBuffer();
  if (!buf) return undefined;
  return [
    {
      filename: "hashrate-logo.png",
      content: buf.toString("base64"),
      content_id: PASSWORD_RESET_LOGO_CID,
      content_type: "image/png",
    },
  ];
}
const JWT_SECRET = env.JWT_SECRET;
const PASSWORD_RESET_TTL_MINUTES = 30;
const RESEND_API_URL = "https://api.resend.com/emails";
let passwordResetStorageReady = false;
type PasswordResetLang = "es" | "en" | "pt";
const LoginSchema = z.object({ username: z.string().min(1).max(200), password: z.string().min(1) });
const RegisterClienteSchema = z.object({
  email: z.string().email().max(200),
  password: z.string().min(6).max(100),
  nombre: z.string().min(1).max(120).trim(),
  apellidos: z.string().min(1).max(120).trim(),
  country: z.string().min(2).max(100).trim(),
  city: z.string().min(1).max(100).trim(),
  celular: z.string().min(6).max(40).trim(),
  telefono: z.string().max(40).trim().optional(),
  lang: z.enum(["es", "en", "pt"]).optional(),
});

const DevSeedUserSchema = z.object({
  email: z.string().email().max(200),
  password: z.string().min(1).max(200),
  role: z.enum(["admin_a", "admin_b", "operador", "lector"]),
});

function parseDevSeedUsersFromEnv(): Array<z.infer<typeof DevSeedUserSchema>> {
  const raw = env.DEV_SEED_USERS_JSON?.trim();
  if (!raw) return [];
  try {
    return z.array(DevSeedUserSchema).parse(JSON.parse(raw) as unknown);
  } catch (e) {
    console.warn("[auth] DEV_SEED_USERS_JSON no válido; no se crean usuarios de seed.", e);
    return [];
  }
}

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: unknown; message?: unknown };
  const code = String(e?.code ?? "");
  const msg = String(e?.message ?? "").toLowerCase();
  return code.includes("23505") || msg.includes("unique");
}

function isEmailUniqueViolation(err: unknown): boolean {
  const e = err as { message?: unknown; detail?: unknown; constraint?: unknown; column?: unknown };
  const haystack = [
    String(e?.message ?? ""),
    String(e?.detail ?? ""),
    String(e?.constraint ?? ""),
    String(e?.column ?? ""),
  ]
    .join(" ")
    .toLowerCase();
  return (
    haystack.includes("users.username") ||
    haystack.includes("users.email") ||
    haystack.includes("clients.email") ||
    haystack.includes("users_username_key") ||
    haystack.includes("users_email_key") ||
    haystack.includes("clients_email_key") ||
    haystack.includes(" username ") ||
    haystack.includes(" email ")
  );
}

function registerFieldLabel(path: string): string {
  const k = path.toLowerCase();
  if (k === "email") return "correo electrónico";
  if (k === "password") return "contraseña";
  if (k === "nombre") return "nombre";
  if (k === "apellidos") return "apellidos";
  if (k === "country") return "país";
  if (k === "city") return "ciudad";
  if (k === "celular") return "celular";
  if (k === "telefono") return "teléfono";
  return path;
}

function formatRegisterValidationMessage(zerr: ZodError): string {
  const issue = zerr.issues[0];
  if (!issue) {
    return "Completá todos los datos requeridos para crear la cuenta.";
  }
  const field = issue.path.length > 0 ? String(issue.path[0]) : "datos";
  const label = registerFieldLabel(field);
  const msg = String(issue.message || "").trim();
  if (!msg) return `Revisá el campo ${label}.`;
  if (msg.toLowerCase().includes("required")) return `Completá el campo ${label}.`;
  return `Revisá ${label}: ${msg}.`;
}

/** Resend en API key de prueba a veces solo permite entregar a un buzón (lo suele indicar en el JSON del 403). */
function parseResendSandboxInboxFrom403(bodyText: string): string | null {
  try {
    const j = JSON.parse(bodyText) as { message?: string };
    const msg = String(j.message || "");
    const m = msg.match(/\(\s*([^\s)]+@[^)\s]+)\s*\)/);
    if (m?.[1]) return m[1].trim().toLowerCase();
  } catch {
    /* ignore */
  }
  return null;
}

function isResendTestingRecipientRestriction403(status: number, bodyText: string): boolean {
  if (status !== 403 && status !== 422) return false;
  const t = bodyText.toLowerCase();
  return (
    t.includes("only send testing") ||
    t.includes("testing emails") ||
    t.includes("send emails to other recipients") ||
    (t.includes("recipient") && t.includes("testing"))
  );
}

/** Si Resend rechazó el remitente (dominio/from), probamos otro candidato antes de rendirnos. */
function shouldTryNextPasswordResetFrom(res: Response, bodyText: string): boolean {
  if (res.ok || res.status === 401) return false;
  if (isResendTestingRecipientRestriction403(res.status, bodyText)) return false;
  const t = bodyText.toLowerCase();
  if (res.status === 422 || res.status === 403 || res.status === 400) {
    return (
      /domain|verify|not verified|unauthorized|invalid|sender|from.?field|from_address|not allowed to use/i.test(
        bodyText
      ) || t.includes("validation_error")
    );
  }
  return false;
}

function passwordResetSandboxRelayEnabled(): boolean {
  const v = String(process.env.PASSWORD_RESET_RESEND_SANDBOX_RELAY ?? "").trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes";
}

/** Si Resend falla por cualquier motivo (p. ej. dominio), enviar copia con el enlace a PASSWORD_RESET_RESEND_RELAY_TO / sales (solo con este flag en producción). */
function passwordResetRelayOnAnyFailure(): boolean {
  const v = String(process.env.PASSWORD_RESET_RELAY_ON_FAILURE ?? "").trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes";
}

function passwordResetRelayGloballyDisabled(): boolean {
  const v = String(process.env.PASSWORD_RESET_DISABLE_RELAY ?? "").trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes";
}

/** En local, relay a sales@ solo si lo pedís explícito (por defecto OFF: no mandamos copia a sales). */
function passwordResetDevRelayEnabled(): boolean {
  const v = String(process.env.PASSWORD_RESET_DEV_RELAY ?? "").trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes";
}

function passwordResetRelayInbox(): string {
  const explicit = String(process.env.PASSWORD_RESET_RESEND_RELAY_TO || "").trim().toLowerCase();
  if (explicit) return explicit;
  const notify = String(process.env.MARKETPLACE_NOTIFY_EMAIL_TO || "").trim().toLowerCase();
  if (notify) return notify;
  return "sales@hashrate.space";
}

function normalizePasswordResetLang(raw?: string | null): PasswordResetLang | null {
  const v = String(raw || "").trim().toLowerCase();
  if (!v) return null;
  if (v.startsWith("pt")) return "pt";
  if (v.startsWith("en")) return "en";
  if (v.startsWith("es")) return "es";
  return null;
}

function resolvePasswordResetLang(req: Request, preferred?: string | null): PasswordResetLang {
  const explicit = normalizePasswordResetLang(preferred);
  if (explicit) return explicit;
  const hdr = String(req.headers["accept-language"] || "").trim();
  const first = hdr.split(",")[0]?.trim() || "";
  const byHeader = normalizePasswordResetLang(first);
  if (byHeader) return byHeader;
  return "es";
}

function passwordResetEmailCopy(lang: PasswordResetLang): {
  subject: string;
  headline: string;
  lead: string;
  cta: string;
  validity: string;
  ignore: string;
  plainText: string;
} {
  if (lang === "en") {
    return {
      subject: "Reset your password - Hashrate Space",
      headline: "Reset your password",
      lead: "We received a request to reset your account password.",
      cta: "Reset password",
      validity: `This link expires in ${PASSWORD_RESET_TTL_MINUTES} minutes.`,
      ignore: "If you did not request this change, you can safely ignore this email.",
      plainText: `We received a request to reset your account password.\n\nOpen this link (valid for ${PASSWORD_RESET_TTL_MINUTES} minutes):\n`,
    };
  }
  if (lang === "pt") {
    return {
      subject: "Redefinir senha - Hashrate Space",
      headline: "Redefinir sua senha",
      lead: "Recebemos uma solicitacao para redefinir a senha da sua conta.",
      cta: "Redefinir senha",
      validity: `Este link expira em ${PASSWORD_RESET_TTL_MINUTES} minutos.`,
      ignore: "Se voce nao solicitou essa alteracao, pode ignorar este e-mail com seguranca.",
      plainText: `Recebemos uma solicitacao para redefinir a senha da sua conta.\n\nAbra este link (valido por ${PASSWORD_RESET_TTL_MINUTES} minutos):\n`,
    };
  }
  return {
    subject: "Restablecer contrasena - Hashrate Space",
    headline: "Restablecer tu contrasena",
    lead: "Recibimos una solicitud para restablecer la contrasena de tu cuenta.",
    cta: "Restablecer contrasena",
    validity: `Este enlace expira en ${PASSWORD_RESET_TTL_MINUTES} minutos.`,
    ignore: "Si no solicitaste este cambio, podes ignorar este correo.",
    plainText: `Recibimos una solicitud para restablecer tu contrasena.\n\nAbri este enlace (valido por ${PASSWORD_RESET_TTL_MINUTES} minutos):\n`,
  };
}

/** Remitente solo para reset (no pisa avisos marketplace). Si no hay override, usa RESEND_FROM_EMAIL. */
function passwordResetFromAddress(): string {
  const explicit = String(process.env.PASSWORD_RESET_FROM_EMAIL || "").trim();
  if (explicit) return explicit;
  const candidates = resendFromCandidates();
  return candidates[0] ?? "";
}

function passwordResetSmtpConfigured(): boolean {
  const host = String(process.env.PASSWORD_RESET_SMTP_HOST || "").trim();
  const user = String(process.env.PASSWORD_RESET_SMTP_USER || "").trim();
  const pass = String(process.env.PASSWORD_RESET_SMTP_PASS || "").trim();
  return !!(host && user && pass);
}

/**
 * Si definís PASSWORD_RESET_SMTP_* (p. ej. buzón de Google Workspace), el mismo mail con el enlace
 * se envía por SMTP al correo que pidió el reset — útil cuando Resend en prueba no entrega a ese destinatario.
 */
async function tryPasswordResetSmtpFallback(to: string, subject: string, text: string, html: string): Promise<boolean> {
  if (!passwordResetSmtpConfigured()) return false;
  const host = String(process.env.PASSWORD_RESET_SMTP_HOST || "").trim();
  const user = String(process.env.PASSWORD_RESET_SMTP_USER || "").trim();
  const pass = String(process.env.PASSWORD_RESET_SMTP_PASS || "").trim();
  const rawPort = String(process.env.PASSWORD_RESET_SMTP_PORT || "587").trim();
  const parsedPort = Number.parseInt(rawPort, 10);
  const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 587;
  const secureRaw = String(process.env.PASSWORD_RESET_SMTP_SECURE || "").trim().toLowerCase();
  const secure = secureRaw === "true" || secureRaw === "1" || port === 465;
  const from =
    String(process.env.PASSWORD_RESET_SMTP_FROM || process.env.PASSWORD_RESET_FROM_EMAIL || "").trim() || user;
  const transporter = nodemailer.createTransport({ host, port, secure, auth: { user, pass } });
  const logoBuf = passwordResetLogoPngBuffer();
  const smtpAttachments = logoBuf
    ? [
        {
          filename: "hashrate-logo.png",
          content: logoBuf,
          cid: PASSWORD_RESET_LOGO_CID,
          contentType: "image/png",
        },
      ]
    : undefined;
  await transporter.sendMail({ from, to, subject, text, html, attachments: smtpAttachments });
  return true;
}

type PasswordResetSendMeta = { sandboxRelayTo?: string };

async function sendPasswordResetEmail(
  to: string,
  resetUrl: string,
  lang: PasswordResetLang,
  meta?: PasswordResetSendMeta
): Promise<void> {
  const copy = passwordResetEmailCopy(lang);
  const subject = copy.subject;
  const text = `${copy.plainText}${resetUrl}\n\n${copy.ignore}`;
  const html = `
    <div style="margin:0;padding:24px;background:#ffffff;font-family:Inter,Segoe UI,Arial,sans-serif;color:#000000">
      <div style="max-width:680px;margin:0 auto;background:#ffffff;border:1px solid #d1d5db;border-radius:16px;overflow:hidden">
        <div style="padding:24px 28px 14px;background:#ffffff">
          ${passwordResetLogoImgHtml()}
        </div>
        <div style="padding:8px 28px 26px">
          <h1 style="margin:0 0 12px;font-size:30px;line-height:1.15;color:#000000">${escapeHtml(copy.headline)}</h1>
          <p style="margin:0 0 20px;font-size:16px;line-height:1.6;color:#000000">${escapeHtml(copy.lead)}</p>
          <a
            href="${resetUrl}"
            style="display:inline-block;background:#16a34a;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;line-height:1;padding:13px 20px;border-radius:10px"
          >${escapeHtml(copy.cta)}</a>
          <hr style="border:none;border-top:1px solid #d1d5db;margin:24px 0 16px" />
          <p style="margin:0 0 8px;font-size:13px;line-height:1.5;color:#000000">${escapeHtml(copy.validity)}</p>
          <p style="margin:0;font-size:13px;line-height:1.5;color:#000000">${escapeHtml(copy.ignore)}</p>
        </div>
      </div>
    </div>
  `.trim();

  /**
   * SMTP (Workspace, etc.) entrega al correo que pidió el reset. En prod y en local va **antes** que Resend
   * para que el usuario reciba el mail en su buzón y no dependa del relay a sales@.
   */
  if (passwordResetSmtpConfigured()) {
    try {
      if (await tryPasswordResetSmtpFallback(to, subject, text, html)) return;
    } catch (smtpErr) {
      console.error("[auth] password-reset SMTP (prioritario al destinatario):", smtpErr);
    }
  }

  const apiKey = normalizeResendApiKey(process.env.RESEND_API_KEY);
  const fromInitial = passwordResetFromAddress();
  if (!apiKey || resendApiKeyLooksInvalid(apiKey) || !fromInitial) {
    try {
      if (await tryPasswordResetSmtpFallback(to, subject, text, html)) return;
    } catch (smtpErr) {
      console.error("[auth] password-reset SMTP (sin Resend válido):", smtpErr);
    }
    if (env.NODE_ENV !== "production") {
      throw new Error(`RESET_EMAIL_NOT_CONFIGURED::${resetUrl}`);
    }
    throw new Error("Email provider no configurado.");
  }

  const resetLogoAttachments = passwordResetLogoResendAttachments();

  async function resendPost(from: string, recipient: string, subj: string, txt: string, htm: string, replyTo?: string) {
    const payload: Record<string, unknown> = {
      from,
      to: [recipient],
      subject: subj,
      text: txt,
      html: htm,
    };
    if (replyTo?.trim()) payload.reply_to = replyTo.trim();
    if (resetLogoAttachments?.length) payload.attachments = resetLogoAttachments;
    return fetch(RESEND_API_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  }

  const fromCandidates = resendFromCandidates();

  let sendFrom = fromInitial;
  let res!: Response;
  let body = "";
  for (let i = 0; i < fromCandidates.length; i++) {
    sendFrom = fromCandidates[i]!;
    res = await resendPost(sendFrom, to, subject, text, html);
    body = await res.text().catch(() => "");
    if (res.ok) break;
    if (res.status === 401) break;
    const tryNext = i < fromCandidates.length - 1 && shouldTryNextPasswordResetFrom(res, body);
    if (!tryNext) break;
  }

  if (!res.ok) {
    try {
      if (await tryPasswordResetSmtpFallback(to, subject, text, html)) {
        return;
      }
    } catch (smtpErr) {
      console.error("[auth] password-reset SMTP fallback:", smtpErr);
    }
  }

  /**
   * Relay a sales@: nunca si PASSWORD_RESET_DISABLE_RELAY=1.
   * Local: solo si PASSWORD_RESET_DEV_RELAY=1 (antes era automático y por eso solo veías sales@).
   * Prod: PASSWORD_RESET_RELAY_ON_FAILURE=1 o PASSWORD_RESET_RESEND_SANDBOX_RELAY=1 + error de prueba/remitente.
   */
  const testingRecipientBlock = isResendTestingRecipientRestriction403(res.status, body);
  const trySandboxRelay =
    !res.ok &&
    res.status !== 401 &&
    !passwordResetRelayGloballyDisabled() &&
    ((env.NODE_ENV !== "production" && passwordResetDevRelayEnabled()) ||
      passwordResetRelayOnAnyFailure() ||
      (passwordResetSandboxRelayEnabled() &&
        (testingRecipientBlock || shouldTryNextPasswordResetFrom(res, body))));

  if (trySandboxRelay) {
    const parsedInbox = parseResendSandboxInboxFrom403(body);
    const relay = (parsedInbox || passwordResetRelayInbox()).trim().toLowerCase();
    if (relay && relay !== to.trim().toLowerCase()) {
      const relaySubject = `${subject} (cuenta: ${to})`;
      const relayText = `Solicitud de restablecimiento para la cuenta: ${to}\n\nAbrí este enlace (válido por ${PASSWORD_RESET_TTL_MINUTES} minutos):\n${resetUrl}\n\nSi no solicitaste este cambio, ignorá este correo. Podés responder para contactar a ${to}.\n`;
      const relayHtml = `<p>Restablecimiento de contraseña para la cuenta <strong>${escapeHtml(to)}</strong>.</p><p><a href="${resetUrl}">Restablecer contraseña</a> (válido por ${PASSWORD_RESET_TTL_MINUTES} minutos).</p><p>Si no solicitaste este cambio, ignorá este correo. Reply-to: ${escapeHtml(to)}</p>`;
      const preferredFrom = String(process.env.PASSWORD_RESET_FROM_EMAIL || "").trim();
      const relayFromCandidates = [...new Set([preferredFrom, sendFrom].filter((x) => x.length > 0))];
      let lastRelayStatus = 0;
      let lastRelayBody = "";
      for (const rf of relayFromCandidates) {
        const resRelay = await resendPost(rf, relay, relaySubject, relayText, relayHtml, to);
        const bodyRelay = await resRelay.text().catch(() => "");
        lastRelayStatus = resRelay.status;
        lastRelayBody = bodyRelay;
        if (resRelay.ok) {
          if (meta) meta.sandboxRelayTo = relay;
          if (process.env.NODE_ENV !== "production") {
            // eslint-disable-next-line no-console
            console.log(`[auth] password-reset: Resend modo prueba → entregado a ${relay} (solicitó ${to}, from=${rf})`);
          } else if (testingRecipientBlock) {
            // eslint-disable-next-line no-console
            console.warn(
              `[auth] password-reset: envío directo a ${to} rechazado por Resend; enlace enviado por relay a ${relay}. Revisá clave API y dominio verificado (From @hashrate.space).`
            );
          }
          return;
        }
      }
      throw new Error(`Resend ${lastRelayStatus}: ${lastRelayBody || "relay failed"}`);
    }
  }

  if (!res.ok) throw new Error(`Resend ${res.status}: ${body || res.statusText}`);
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function ensurePasswordResetStorage(): Promise<void> {
  if (passwordResetStorageReady) return;
  await db.prepare(
    `CREATE TABLE IF NOT EXISTS password_reset_tokens (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      email TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      used_at TEXT,
      requested_ip TEXT,
      requested_user_agent TEXT
    )`
  ).run();
  await db.prepare("CREATE INDEX IF NOT EXISTS idx_pwd_reset_user_created ON password_reset_tokens(user_id, created_at)").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS idx_pwd_reset_email_created ON password_reset_tokens(email, created_at)").run();
  passwordResetStorageReady = true;
}

/** Asegurar que los usuarios definidos en `DEV_SEED_USERS_JSON` existan (solo no-producción). */
async function ensureDefaultUser(): Promise<void> {
  for (const { email, password, role } of parseDevSeedUsersFromEnv()) {
    let existing = (await db.prepare("SELECT id FROM users WHERE username = ?").get(email)) as { id: number } | undefined;
    if (!existing) {
      try {
        existing = (await db.prepare("SELECT id FROM users WHERE email = ?").get(email)) as { id: number } | undefined;
      } catch {
        /* columna email no existe */
      }
    }
    const hash = bcrypt.hashSync(password, 10);
    if (!existing) {
      try {
        await db.prepare("INSERT INTO users (username, email, password_hash, role) VALUES (?, ?, ?, ?)").run(email, email, hash, role);
      } catch {
        await db.prepare("INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)").run(email, hash, role);
      }
    }
    /* No sobrescribir contraseña si el usuario ya existe: respeta "Cambiar contraseña" */
  }
  try {
    await db.prepare("UPDATE users SET email = username WHERE email IS NULL OR email = ''").run();
  } catch {
    /* columna email puede no existir en BD muy antigua */
  }
}

/** Registro público: cuenta `users` rol cliente + fila en `clients` (tienda online). */
authRouter.post("/auth/register-cliente", registerClienteRateLimit, async (req, res) => {
  const parsed = RegisterClienteSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: {
        code: "REGISTER_VALIDATION_ERROR",
        message: formatRegisterValidationMessage(parsed.error),
      },
    });
  }
  const body = parsed.data;
  const emailNorm = body.email.trim().toLowerCase();
  const password = body.password;
  const hash = bcrypt.hashSync(password, 10);
  const telefonoFijo = body.telefono?.trim() ? body.telefono.trim() : null;

  try {
    let dup: { id: number } | undefined;
    try {
      dup = (await db.prepare("SELECT id FROM users WHERE username = ? OR email = ?").get(emailNorm, emailNorm)) as { id: number } | undefined;
    } catch {
      dup = (await db.prepare("SELECT id FROM users WHERE username = ?").get(emailNorm)) as { id: number } | undefined;
    }
    if (dup) {
      return res.status(409).json({
        error: {
          code: "EMAIL_ALREADY_REGISTERED",
          message:
            "Este correo electrónico ya está asociado a una cuenta en el sistema. No podés crear una cuenta nueva con el mismo correo. Si ya tenés usuario, iniciá sesión con tu contraseña.",
        },
      });
    }
    const dupClientEmail = (await db
      .prepare("SELECT id, user_id FROM clients WHERE LOWER(TRIM(COALESCE(email, ''))) = ? LIMIT 1")
      .get(emailNorm)) as { id: number; user_id?: number | null } | undefined;
    let reusableClientId: number | null = null;
    if (dupClientEmail) {
      const linkedUserId = Number(dupClientEmail.user_id ?? 0);
      if (Number.isFinite(linkedUserId) && linkedUserId > 0) {
        return res.status(409).json({
          error: {
            code: "EMAIL_ALREADY_REGISTERED",
            message:
              "Este correo electrónico ya está asociado a una cuenta en el sistema. No podés crear una cuenta nueva con el mismo correo. Si ya tenés usuario, iniciá sesión con tu contraseña.",
          },
        });
      }
      const cid = Number(dupClientEmail.id);
      reusableClientId = Number.isFinite(cid) && cid > 0 ? cid : null;
    }
    await db.transaction(async (tx) => {
      await ensureEmailVerificationStorage();
      let insUser;
      try {
        insUser = await tx
          .prepare(
            "INSERT INTO users (username, email, password_hash, role, email_verified_at) VALUES (?, ?, ?, 'cliente', NULL)"
          )
          .run(emailNorm, emailNorm, hash);
      } catch {
        insUser = await tx
          .prepare("INSERT INTO users (username, email, password_hash, role) VALUES (?, ?, ?, 'cliente')")
          .run(emailNorm, emailNorm, hash);
      }
      let uid = insUser.lastInsertRowid;
      if (uid == null || !Number.isFinite(Number(uid))) {
        const row = (await tx.prepare("SELECT id FROM users WHERE username = ?").get(emailNorm)) as { id: number } | undefined;
        uid = row?.id ?? null;
      }
      if (uid == null || !Number.isFinite(Number(uid))) {
        throw new Error("No se obtuvo el id de usuario tras el registro.");
      }
      if (reusableClientId != null) {
        await tx
          .prepare(
            `UPDATE clients
               SET name = ?,
                   name2 = ?,
                   phone = ?,
                   phone2 = ?,
                   email = ?,
                   city = ?,
                   usuario = ?,
                   documento_identidad = ?,
                   country = ?,
                   user_id = ?
             WHERE id = ?`
          )
          .run(
            body.nombre.trim(),
            body.apellidos.trim(),
            body.celular.trim(),
            telefonoFijo,
            emailNorm,
            body.city.trim(),
            emailNorm,
            null,
            body.country.trim(),
            uid,
            reusableClientId
          );
      } else {
        const code = await allocateNextTiendaOnlineClientCode(tx as TiendaSeqTx);
        await tx
          .prepare(
            `INSERT INTO clients (code, name, name2, phone, phone2, email, email2, address, address2, city, city2, usuario, documento_identidad, country, user_id)
             VALUES (?, ?, ?, ?, ?, ?, NULL, ?, NULL, ?, NULL, ?, ?, ?, ?)`
          )
          .run(
            code,
            body.nombre.trim(),
            body.apellidos.trim(),
            body.celular.trim(),
            telefonoFijo,
            emailNorm,
            null,
            body.city.trim(),
            emailNorm,
            null,
            body.country.trim(),
            uid
          );
      }
    });
  } catch (e: unknown) {
    if (isUniqueViolation(e)) {
      if (isEmailUniqueViolation(e)) {
        return res.status(409).json({
          error: {
            code: "EMAIL_ALREADY_REGISTERED",
            message:
              "Este correo electrónico ya está asociado a una cuenta en el sistema. No podés crear una cuenta nueva con el mismo correo. Si ya tenés usuario, iniciá sesión con tu contraseña.",
          },
        });
      }
      return res.status(409).json({
        error: {
          code: "REGISTER_DUPLICATE_DATA",
          message:
            "Ya existe un registro con alguno de estos datos (correo, teléfono u otro campo único). Verificá la información e intentá nuevamente.",
        },
      });
    }
    const msg = e instanceof Error ? e.message : String(e);
    console.error("register-cliente:", e);
    const msgNorm = String(msg || "").toLowerCase();
    const userFacingMsg = msgNorm.includes("check constraint")
      ? "Hay datos inválidos en el formulario. Revisá los campos e intentá nuevamente."
      : msgNorm.includes("foreign key")
        ? "Hay una referencia inválida en los datos enviados. Revisá país, ciudad o celular."
        : env.NODE_ENV === "development"
          ? msg
          : "No se pudo crear la cuenta por un error del servidor. Intentá nuevamente en unos minutos.";
    return res.status(500).json({ error: { code: "REGISTER_FAILED", message: userFacingMsg } });
  }
  let row: { id: number; username: string; email?: string | null; password_hash: string; role: string; usuario?: string | null } | undefined;
  try {
    row = (await db.prepare("SELECT id, username, email, password_hash, role, usuario FROM users WHERE username = ?").get(emailNorm)) as typeof row;
  } catch {
    row = (await db.prepare("SELECT id, username, password_hash, role FROM users WHERE username = ?").get(emailNorm)) as typeof row;
  }
  if (!row) {
    return res.status(500).json({ error: { message: "Cuenta creada pero no se pudo completar el registro." } });
  }

  const displayName = `${body.nombre.trim()} ${body.apellidos.trim()}`.trim();
  const welcomeLang = parseMarketplaceWelcomeLang(req, body.lang);
  let activationUrlForDev = "";
  try {
    const { rawToken } = await createEmailVerificationToken({
      userId: row.id,
      email: emailNorm,
      displayName,
      lang: welcomeLang,
      req,
    });
    const origin = resolvePublicAppOrigin(req);
    const qp = new URLSearchParams({ token: rawToken, lang: welcomeLang });
    activationUrlForDev = `${origin}/activate-account?${qp.toString()}`;
    await sendMarketplaceAccountActivationEmail({
      to: emailNorm,
      displayName,
      activationUrl: activationUrlForDev,
      lang: welcomeLang,
      ttlHours: EMAIL_VERIFICATION_TTL_HOURS,
      req,
    });
  } catch (activationErr) {
    console.error("[auth] register-cliente: no se pudo enviar correo de activación:", activationErr);
    if (env.NODE_ENV === "production") {
      return res.status(422).json({
        error: {
          code: "ACTIVATION_EMAIL_FAILED",
          message:
            "Tu cuenta fue creada, pero no pudimos enviar el correo de activación. Intentá nuevamente en unos minutos o contactá a sales@hashrate.space.",
        },
      });
    }
  }

  const devNote =
    env.NODE_ENV !== "production" && activationUrlForDev
      ? ` En desarrollo podés activar con este enlace: ${activationUrlForDev}`
      : "";

  return res.status(201).json({
    ok: true,
    requiresEmailVerification: true,
    email: emailNorm,
    message: `Te enviamos un correo para activar tu cuenta. Revisá tu bandeja (incluido spam) y hacé clic en el enlace.${devNote}`,
  });
});

const PasswordResetRequestSchema = z.object({
  email: z.string().email().max(200),
  source: z.enum(["sgi", "marketplace"]).optional(),
  lang: z.enum(["es", "en", "pt"]).optional(),
});

const PasswordResetConfirmSchema = z.object({
  token: z.string().min(20).max(300),
  password: z.string().min(6).max(100),
});

/** Solicitud de restablecimiento: valida que el correo exista; relay a sales solo con flags (ver PASSWORD_RESET_DEV_RELAY en local). */
authRouter.post("/auth/password-reset-request", loginRateLimit, async (req, res) => {
  const parsed = PasswordResetRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: { code: "VALIDATION", message: "Ingresá un correo electrónico válido." },
    });
  }
  const emailNorm = parsed.data.email.trim().toLowerCase();
  const locale = resolvePasswordResetLang(req, parsed.data.lang);
  try {
    await ensurePasswordResetStorage();
    const sendMeta: PasswordResetSendMeta = {};
    const row = (await db
      .prepare("SELECT id, username, email FROM users WHERE LOWER(TRIM(COALESCE(email, username))) = ? LIMIT 1")
      .get(emailNorm)) as { id: number; username: string; email?: string | null } | undefined;
    if (!row?.id) {
      return res.status(404).json({
        error: { code: "INVALID_EMAIL", message: "MAIL INVALIDO" },
      });
    }
    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
    const now = new Date();
    const exp = new Date(now.getTime() + PASSWORD_RESET_TTL_MINUTES * 60_000);
    const userId = Number(row.id);
    const ip = (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() || req.socket?.remoteAddress || "";
    const ua = String(req.headers["user-agent"] || "").slice(0, 500);
    await db.prepare("UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL").run(now.toISOString(), userId);
    await db
      .prepare(
        `INSERT INTO password_reset_tokens (token_hash, user_id, email, expires_at, created_at, requested_ip, requested_user_agent)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(tokenHash, userId, emailNorm, exp.toISOString(), now.toISOString(), ip, ua);
    const origin = resolvePublicAppOrigin(req);
    const qp = new URLSearchParams({ token: rawToken });
    if (parsed.data.source) qp.set("source", parsed.data.source);
    qp.set("lang", locale);
    const resetUrl = `${origin}/reset-password?${qp.toString()}`;
    try {
      await sendPasswordResetEmail(emailNorm, resetUrl, locale, sendMeta);
    } catch (mailErr) {
      console.error("[auth] password-reset-request email:", mailErr);
      const mailMsg = mailErr instanceof Error ? mailErr.message : String(mailErr);
      if (env.NODE_ENV !== "production") {
        const missingKeyHint = mailMsg.startsWith("RESET_EMAIL_NOT_CONFIGURED::")
          ? " Falta `RESEND_API_KEY` en `.env.resend.local` (reiniciá `npm run dev`)."
          : " En local, Resend a menudo no entrega a destinatarios que no sean el buzón autorizado del proyecto (modo prueba).";
        return res.status(200).json({
          ok: true,
          message: `Desarrollo: el correo no se pudo enviar a ${emailNorm}.${missingKeyHint} Usá este enlace (el token quedó guardado): ${resetUrl}`,
        });
      }
      try {
        await db.prepare("DELETE FROM password_reset_tokens WHERE token_hash = ?").run(tokenHash);
      } catch (delErr) {
        console.error("[auth] password-reset-request rollback token:", delErr);
      }
      return res.status(422).json({
        error: {
          code: "EMAIL_SEND_FAILED",
          message: `No se pudo enviar el correo a ${emailNorm}. Usá clave Resend de producción y From @hashrate.space, o definí PASSWORD_RESET_SMTP_* para enviar al usuario desde tu servidor de correo. Relay opcional a sales: PASSWORD_RESET_RELAY_ON_FAILURE=1.`,
        },
      });
    }
    const relayNote = sendMeta.sandboxRelayTo
      ? ` Revisá también ${sendMeta.sandboxRelayTo} si no ves el correo en ${emailNorm} (envío de respaldo en modo prueba Resend).`
      : "";
    const devLinkNote =
      env.NODE_ENV !== "production"
        ? ` En desarrollo podés abrir este enlace directo: ${resetUrl}`
        : "";
    return res.status(200).json({
      ok: true,
      message: `Te enviamos un enlace para restablecer la contraseña. Revisá tu correo (incluido spam).${relayNote}${devLinkNote}`,
    });
  } catch (e) {
    console.error("password-reset-request:", e);
    return res.status(500).json({ error: { message: "Error interno." } });
  }
});

/** Confirmación de restablecimiento: token de un solo uso. */
authRouter.post("/auth/password-reset-confirm", loginRateLimit, async (req, res) => {
  const parsed = PasswordResetConfirmSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { message: "Token y contraseña válidos son obligatorios." } });
  }
  const tokenHash = crypto.createHash("sha256").update(parsed.data.token.trim()).digest("hex");
  const nowIso = new Date().toISOString();
  try {
    await ensurePasswordResetStorage();
    const tok = (await db
      .prepare(
        `SELECT token_hash, user_id, expires_at, used_at
         FROM password_reset_tokens
         WHERE token_hash = ?
         ORDER BY created_at DESC
         LIMIT 1`
      )
      .get(tokenHash)) as { token_hash: string; user_id: number; expires_at: string; used_at?: string | null } | undefined;
    if (!tok || tok.used_at) {
      return res.status(400).json({ error: { message: "El enlace es inválido o ya fue utilizado." } });
    }
    if (String(tok.expires_at || "") <= nowIso) {
      return res.status(400).json({ error: { message: "El enlace expiró. Solicitá uno nuevo." } });
    }
    const newHash = bcrypt.hashSync(parsed.data.password, 10);
    await db.transaction(async (tx) => {
      await tx.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(newHash, tok.user_id);
      await tx.prepare("UPDATE password_reset_tokens SET used_at = ? WHERE token_hash = ?").run(nowIso, tok.token_hash);
      await tx
        .prepare("UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND token_hash <> ? AND used_at IS NULL")
        .run(nowIso, tok.user_id, tok.token_hash);
    });
    return res.json({ ok: true });
  } catch (e) {
    console.error("password-reset-confirm:", e);
    return res.status(500).json({ error: { message: "No se pudo restablecer la contraseña." } });
  }
});

const EmailVerificationConfirmSchema = z.object({
  token: z.string().min(20).max(300),
});

const EmailVerificationResendSchema = z.object({
  email: z.string().email().max(200),
  lang: z.enum(["es", "en", "pt"]).optional(),
});

/** Activa cuenta marketplace con token del correo; luego envía bienvenida e inicia sesión. */
authRouter.post("/auth/verify-email", loginRateLimit, async (req, res) => {
  const parsed = EmailVerificationConfirmSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { message: "Enlace de activación inválido." } });
  }
  const tokenHash = hashEmailVerificationToken(parsed.data.token.trim());
  const nowIso = new Date().toISOString();
  try {
    await ensureEmailVerificationStorage();
    const tok = await findEmailVerificationToken(tokenHash);
    if (!tok || tok.used_at) {
      return res.status(400).json({ error: { message: "El enlace es inválido o ya fue utilizado." } });
    }
    if (String(tok.expires_at || "") <= nowIso) {
      return res.status(400).json({ error: { message: "El enlace expiró. Solicitá uno nuevo desde acceso." } });
    }
    const userRow = (await db
      .prepare("SELECT id, username, email, password_hash, role, usuario FROM users WHERE id = ?")
      .get(tok.user_id)) as
      | { id: number; username: string; email?: string | null; password_hash: string; role: string; usuario?: string | null }
      | undefined;
    if (!userRow || userRow.role !== "cliente") {
      return res.status(400).json({ error: { message: "Cuenta no encontrada para activar." } });
    }
    const alreadyVerified = await isMarketplaceClienteEmailVerified(userRow.id, userRow.role);
    if (!alreadyVerified) {
      await markUserEmailVerified(userRow.id, tok.token_hash);
    }
    const lang = tok.lang === "en" || tok.lang === "pt" ? tok.lang : "es";
    try {
      await sendMarketplaceWelcomeEmail({
        to: tok.email,
        email: tok.email,
        displayName: tok.display_name,
        lang,
        siteOrigin: resolvePublicAppOrigin(req),
      });
    } catch (welcomeErr) {
      console.error("[auth] verify-email: bienvenida no enviada:", welcomeErr);
    }
    const userId = userRow.id;
    const { celular, telefono } = await getTiendaPhonesForUserId(userId);
    const user: AuthUser = {
      id: userId,
      username: userRow.username,
      email: userRow.email ?? userRow.username,
      role: "cliente",
      usuario: userRow.usuario ?? undefined,
      celular,
      telefono,
    };
    const token = jwt.sign({ sub: userRow.username, userId }, JWT_SECRET, { expiresIn: "7d" });
    appendAuthCookie(res, token);
    return res.status(200).json({
      ok: true,
      alreadyVerified: alreadyVerified,
      message: alreadyVerified
        ? "Tu cuenta ya estaba activada. Podés iniciar sesión."
        : "Cuenta activada correctamente. Te enviamos un correo de bienvenida.",
      user,
      ...(env.NODE_ENV !== "production" ? { token } : {}),
    });
  } catch (e) {
    console.error("verify-email:", e);
    return res.status(500).json({ error: { message: "No se pudo activar la cuenta." } });
  }
});

/** Reenvía correo de activación si la cuenta cliente sigue sin verificar. */
authRouter.post("/auth/resend-verification-email", loginRateLimit, async (req, res) => {
  const parsed = EmailVerificationResendSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { message: "Ingresá un correo electrónico válido." } });
  }
  const emailNorm = parsed.data.email.trim().toLowerCase();
  const lang = parseMarketplaceWelcomeLang(req, parsed.data.lang);
  try {
    const row = await findUnverifiedClienteByEmail(emailNorm);
    if (!row) {
      return res.status(200).json({
        ok: true,
        message:
          "Si existe una cuenta pendiente de activación con ese correo, te enviamos un nuevo enlace. Revisá tu bandeja.",
      });
    }
    const { rawToken } = await createEmailVerificationToken({
      userId: row.id,
      email: emailNorm,
      displayName: row.display_name,
      lang,
      req,
    });
    const origin = resolvePublicAppOrigin(req);
    const activationUrl = `${origin}/activate-account?${new URLSearchParams({ token: rawToken, lang }).toString()}`;
    await sendMarketplaceAccountActivationEmail({
      to: emailNorm,
      displayName: row.display_name,
      activationUrl,
      lang,
      ttlHours: EMAIL_VERIFICATION_TTL_HOURS,
      req,
    });
    const devNote = env.NODE_ENV !== "production" ? ` Enlace dev: ${activationUrl}` : "";
    return res.status(200).json({
      ok: true,
      message: `Te enviamos un nuevo enlace de activación a ${emailNorm}. Revisá tu correo.${devNote}`,
    });
  } catch (e) {
    console.error("resend-verification-email:", e);
    return res.status(500).json({ error: { message: "No se pudo reenviar el correo de activación." } });
  }
});

authRouter.post("/auth/login", loginRateLimit, async (req, res) => {
  /* Solo desarrollo: evita sembrar credenciales por defecto en producción. */
  if (env.NODE_ENV !== "production") {
    try {
      await ensureDefaultUser();
    } catch (e) {
      console.warn("ensureDefaultUser (no bloquea login):", e);
    }
  }
  const parsed = LoginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { message: "Usuario y contraseña requeridos" } });
  }
  const { username, password } = parsed.data;
  const loginName = username.trim();
  let row:
    | { id: number; username: string; email?: string | null; password_hash: string; role: string; usuario?: string | null }
    | undefined;
  try {
    const fetched = await fetchUserRowForLogin(loginName);
    row = fetched
      ? (fetched as {
          id: number;
          username: string;
          email?: string | null;
          password_hash: string;
          role: string;
          usuario?: string | null;
        })
      : undefined;
  } catch (e2) {
    console.error("login db error:", e2);
    return res.status(500).json({ error: { message: "Error al consultar usuario. Revisá la base de datos." } });
  }
  const rejectLogin = () => {
    recordAuthFailure(req, loginName);
    return res.status(401).json({ error: { message: "Usuario o contraseña incorrectos" } });
  };
  if (!row) {
    return rejectLogin();
  }
  const hashRaw = row.password_hash;
  const hash = typeof hashRaw === "string" ? hashRaw.trim() : "";
  if (!hash || !/^\$2[aby]\$\d{2}\$/.test(hash)) {
    console.warn("login: usuario sin password_hash bcrypt válido (id=%s)", row.id);
    return rejectLogin();
  }
  let passwordOk = false;
  try {
    passwordOk = bcrypt.compareSync(password, hash);
  } catch (e) {
    console.error("login bcrypt compare:", e);
    return rejectLogin();
  }
  if (!passwordOk) {
    return rejectLogin();
  }
  const roleEarly = row.role as AuthUser["role"];
  if (roleEarly === "cliente") {
    const verifiedAt = (row as Record<string, unknown>).email_verified_at;
    const verified =
      verifiedAt != null && String(verifiedAt).trim() !== ""
        ? true
        : await isMarketplaceClienteEmailVerified(Number(row.id), roleEarly);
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
  try {
    const userId = typeof row.id === "number" ? row.id : Number(String(row.id).trim());
    if (!Number.isFinite(userId) || userId < 1) {
      return res.status(500).json({ error: { message: "Id de usuario inválido en la base de datos." } });
    }
    const { celular, telefono } = await getTiendaPhonesForUserId(userId);
    const role = row.role as AuthUser["role"];
    const grantsRaw = (row as Record<string, unknown>).admin_b_grants_json;
    const lectorRaw = (row as Record<string, unknown>).lector_grants_json;
    const adminGrants =
      role === "admin_b" || role === "operador"
        ? parseAdminBGrantsJson(typeof grantsRaw === "string" ? grantsRaw : null)
        : undefined;
    const lectorGrants =
      role === "lector" ? parseLectorGrantsJson(typeof lectorRaw === "string" ? lectorRaw : null) : undefined;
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
      ...(lectorGrants !== undefined
        ? { lector_grants: lectorGrants, kryptex_asignado: kryptexAsignado }
        : {}),
      celular,
      telefono,
    };
    const token = jwt.sign({ sub: row.username, userId }, JWT_SECRET, { expiresIn: "7d" });
    appendAuthCookie(res, token);
    const ip = (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() || req.socket?.remoteAddress || "";
    const userAgent = (req.headers["user-agent"] as string) || "";
    try {
      await db.prepare("INSERT INTO user_activity (user_id, event, ip_address, user_agent) VALUES (?, 'login', ?, ?)").run(userId, ip, userAgent);
    } catch (e) {
      console.error("user_activity login insert:", e);
    }
    if (env.NODE_ENV === "production") {
      return res.json({ user });
    }
    return res.json({ token, user });
  } catch (e) {
    console.error("login sign error:", e);
    return res.status(500).json({ error: { message: "Error al generar la sesión." } });
  }
});

authRouter.get("/auth/me", requireAuth, (req, res) => {
  res.json({ user: req.user });
});

/**
 * Revalida la contraseña de la sesión y entrega un token de visita para Mi cartera.
 * El token no se guarda en claro: solo su hash, atado a esta sesión.
 */
authRouter.post("/auth/cartera-unlock", loginRateLimit, requireAuth, async (req, res) => {
  const parsed = z.object({ password: z.string().min(1).max(200) }).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { message: "Contraseña requerida" } });
  }
  const userId = req.user!.id;
  const sessionHash = sessionHashFromRequest(req);
  if (!sessionHash) {
    return res.status(401).json({ error: { message: "Token requerido" } });
  }
  let row: { password_hash?: string } | undefined;
  try {
    row = (await db.prepare("SELECT password_hash FROM users WHERE id = ?").get(userId)) as typeof row;
  } catch (e) {
    console.error("cartera-unlock db error:", e);
    return res.status(500).json({ error: { message: "Error al consultar usuario" } });
  }
  const hashRaw = row?.password_hash;
  const hash = typeof hashRaw === "string" ? hashRaw.trim() : "";
  if (!hash || !/^\$2[aby]\$\d{2}\$/.test(hash)) {
    return res.status(409).json({
      error: {
        code: "NO_PASSWORD",
        message: "Esta cuenta no tiene contraseña de acceso. No se puede desbloquear Mi cartera con este método.",
      },
    });
  }
  let passwordOk = false;
  try {
    passwordOk = bcrypt.compareSync(parsed.data.password, hash);
  } catch (e) {
    console.error("cartera-unlock bcrypt compare:", e);
    passwordOk = false;
  }
  if (!passwordOk) {
    recordAuthFailure(req, req.user!.username);
    return res.status(401).json({ error: { message: "Contraseña incorrecta" } });
  }
  try {
    const unlockToken = await issueCarteraUnlock(userId, sessionHash);
    res.setHeader("Cache-Control", "no-store");
    return res.json({ ok: true, unlockToken });
  } catch (e) {
    console.error("cartera-unlock issue:", e);
    return res.status(500).json({ error: { message: "No se pudo desbloquear Mi cartera." } });
  }
});

authRouter.post("/auth/cartera-lock", requireAuth, async (req, res) => {
  const sessionHash = sessionHashFromRequest(req);
  try {
    await revokeCarteraUnlock(req.user!.id, sessionHash);
  } catch (e) {
    console.error("cartera-lock:", e);
    return res.status(500).json({ error: { message: "No se pudo bloquear Mi cartera." } });
  }
  res.setHeader("Cache-Control", "no-store");
  return res.json({ ok: true });
});

authRouter.post("/auth/verify-password", requireAuth, async (req, res) => {
  const parsed = z.object({ password: z.string().min(1) }).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { message: "Contraseña requerida" } });
  }
  const userId = req.user!.id;
  const password = parsed.data.password.trim();
  let row: { password_hash?: string; username?: string } | undefined;
  try {
    row = (await db.prepare("SELECT password_hash, username FROM users WHERE id = ?").get(userId)) as typeof row;
  } catch (e) {
    console.error("verify-password db error:", e);
    return res.status(500).json({ error: { message: "Error al consultar usuario" } });
  }
  if (!row) {
    return res.status(401).json({ error: { message: "Usuario no encontrado" } });
  }
  const rowAny = row as Record<string, unknown>;
  const hash = (row.password_hash ?? rowAny.password_hash ?? rowAny.Password_hash) as string | undefined;
  const valid = hash && typeof hash === "string" && bcrypt.compareSync(password, hash);
  if (valid) {
    return res.json({ valid: true });
  }
  return res.status(401).json({ error: { message: "Contraseña incorrecta" } });
});

authRouter.post("/auth/logout", requireAuth, async (req, res) => {
  const userId = req.user!.id;
  const ip = (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() || req.socket?.remoteAddress || "";
  const userAgent = (req.headers["user-agent"] as string) || "";
  try {
    const now = new Date();
    let durationSec: number | null = null;
    const lastLogin = (await db.prepare(
      "SELECT id, created_at FROM user_activity WHERE user_id = ? AND event = 'login' AND duration_seconds IS NULL ORDER BY created_at DESC LIMIT 1"
    ).get(userId)) as { id: number; created_at: string } | undefined;
    if (lastLogin) {
      const loginAt = new Date(lastLogin.created_at).getTime();
      durationSec = Math.round((now.getTime() - loginAt) / 1000);
      await db.prepare("UPDATE user_activity SET duration_seconds = ? WHERE id = ?").run(durationSec, lastLogin.id);
    }
    await db.prepare(
      "INSERT INTO user_activity (user_id, event, ip_address, user_agent, duration_seconds) VALUES (?, 'logout', ?, ?, ?)"
    ).run(userId, ip, userAgent, durationSec);
  } catch (e) {
    console.error("user_activity logout:", e);
  }
  try {
    await revokeCarteraUnlock(userId);
  } catch (e) {
    console.error("cartera unlock revoke on logout:", e);
  }
  appendClearAuthCookie(res);
  res.status(204).send();
});

export { authRouter, ensureDefaultUser };
