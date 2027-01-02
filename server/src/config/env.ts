import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import dotenv from "dotenv";
import {
  effectiveResendFromEmail,
  effectiveResendFromEmailOrDefault,
  normalizeResendApiKey,
  resendApiKeyLooksInvalid,
} from "./resendFrom.js";
import { applyLegacyHashratePublicUrlEnv } from "../lib/publicAppOrigin.js";

// Cargar .env desde múltiples ubicaciones (localhost puede ejecutarse desde raíz o server/)
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.join(__dirname, "..", "..");
const projectRoot = path.join(serverDir, "..");

// En Vercel las env ya vienen inyectadas; override:true de un .env empaquetado
// las borra (p. ej. TELEGRAM_* vacíos) y el bot queda “sin token”.
const dotenvOverride = !process.env.VERCEL;
dotenv.config();
const serverEnv = path.join(serverDir, ".env");
if (fs.existsSync(serverEnv)) dotenv.config({ path: serverEnv, override: dotenvOverride });
const rootEnv = path.join(projectRoot, ".env");
if (fs.existsSync(rootEnv)) dotenv.config({ path: rootEnv, override: dotenvOverride });
const rootLocal = path.join(projectRoot, ".env.local");
if (fs.existsSync(rootLocal)) dotenv.config({ path: rootLocal, override: dotenvOverride });
const resendLocal = path.join(projectRoot, ".env.resend.local");
if (fs.existsSync(resendLocal)) dotenv.config({ path: resendLocal, override: dotenvOverride });

applyLegacyHashratePublicUrlEnv();

/** Supabase a veces exporta solo `DATABASE_URL`; alineamos con lo que usa el adaptador PG. */
(() => {
  if (process.env.SUPABASE_DATABASE_URL?.trim()) return;
  const d = process.env.DATABASE_URL?.trim();
  if (!d) return;
  if (!/^postgres(ql)?:\/\//i.test(d)) return;
  if (!/supabase\.co|pooler\.supabase\.com/i.test(d)) return;
  process.env.SUPABASE_DATABASE_URL = d;
  if (process.env.NODE_ENV !== "production") {
    // eslint-disable-next-line no-console
    console.log("[env] DATABASE_URL detectada como Postgres Supabase → se usa como SUPABASE_DATABASE_URL.");
  }
})();

/** Evita 401 de Resend por `re_re_…` (doble prefijo) o comillas en .env. */
(() => {
  const raw = process.env.RESEND_API_KEY;
  if (raw === undefined) return;
  const norm = normalizeResendApiKey(raw);
  if (norm !== String(raw).trim()) {
    process.env.RESEND_API_KEY = norm;
    if (process.env.NODE_ENV !== "production" && norm.length > 0) {
      // eslint-disable-next-line no-console
      console.warn(
        "[email] RESEND_API_KEY se normalizó (comillas envolventes o prefijo re_ duplicado). Si Resend sigue con 401, creá otra clave en https://resend.com/api-keys"
      );
    }
  }
})();

const defaultSqlitePath = process.env.VERCEL ? "/tmp/data.db" : "data.db";
/** Valor por defecto del schema; en producción está prohibido (firma de JWT trivial). */
export const JWT_SECRET_DEV_DEFAULT = "cambiar-en-produccion-secreto-jwt-muy-largo";

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().default(8080),
    SQLITE_PATH: z.string().default(defaultSqlitePath),
    /** Orígenes permitidos separados por coma (ej. https://app.tudominio.com,http://localhost:5174). Si no se define, CORS refleja el Origin del cliente (modo actual). */
    CORS_ORIGIN: z.string().optional(),
    JWT_SECRET: z.string().min(16).default(JWT_SECRET_DEV_DEFAULT),
    /** API key de Render (https://dashboard.render.com → Account Settings → API Keys). Usado para listar servicios y disparar deploy desde la app. */
    RENDER_API_KEY: z.string().optional(),
    /** Supabase: conexión directa a Postgres. Si está definida, la app usa PostgreSQL (Supabase) en lugar de SQLite. */
    SUPABASE_DATABASE_URL: z.string().min(10).optional(),
    /** Host del pooler (ej. aws-1-us-east-1.pooler.supabase.com). Copiar desde Supabase Dashboard. */
    SUPABASE_POOLER_HOST: z.string().optional(),
    /**
     * Cookie de sesión (`hrs_auth`) en producción: `none` si el front y la API son distintos sitios (ej. sgi → Render);
     * `lax` si comparten sitio y solo cambian subdominios según política del navegador.
     */
    AUTH_COOKIE_SAMESITE: z.enum(["lax", "none", "strict"]).optional(),
    /**
     * Solo desarrollo/test: JSON opcional para crear usuarios al primer login.
     * Ej.: [{"email":"admin@local.test","password":"...","role":"admin_a"}]
     */
    DEV_SEED_USERS_JSON: z.string().optional(),
    /** Token personal de Calendly (Integrations → API & Webhooks) para agenda de reuniones en SGI. */
    CALENDLY_API_TOKEN: z.string().optional(),
    /** Clave de Gemini (Google AI Studio). Solo servidor; nunca se envía al navegador. */
    GEMINI_API_KEY: z.string().optional(),
    /** Modelo Gemini. Por defecto gemini-3.8-flash (plan gratis). */
    GEMINI_MODEL: z.string().optional(),
    /** Solo fuera de producción: 1 responde sin llamar a Gemini. */
    GEMINI_MOCK: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV !== "production") return;
    const s = data.JWT_SECRET;
    if (s === JWT_SECRET_DEV_DEFAULT || s.includes("cambiar-en-produccion")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "En producción definí JWT_SECRET con un valor aleatorio largo (≥32 caracteres). No uses el placeholder de desarrollo.",
        path: ["JWT_SECRET"],
      });
    } else if (s.length < 32) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "En producción JWT_SECRET debe tener al menos 32 caracteres.",
        path: ["JWT_SECRET"],
      });
    }
  });

export type Env = z.infer<typeof EnvSchema>;
export const env: Env = EnvSchema.parse(process.env);

(() => {
  const tok = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const pid = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const to = process.env.WHATSAPP_NOTIFY_TO?.trim();
  if (tok && pid && to) {
    // eslint-disable-next-line no-console
    console.log(
      "[whatsapp] Avisos de órdenes (marketplace): activos (plantilla requiere aprobación en Meta; revisá logs al generar orden)."
    );
  } else {
    // eslint-disable-next-line no-console
    console.log(
      "[whatsapp] Avisos de órdenes (marketplace): no configurados. Definí en .env: WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_NOTIFY_TO (y plantilla en Meta; ver server/docs/WHATSAPP_MARKETPLACE.md)."
    );
  }
  if (process.env.TELEGRAM_BOT_TOKEN?.trim()) {
    // eslint-disable-next-line no-console
    console.log("[telegram] Wire cripto: bot token OK (ver server/docs/TELEGRAM_WIRE.md).");
  } else {
    // eslint-disable-next-line no-console
    console.log(
      "[telegram] Wire cripto: sin TELEGRAM_BOT_TOKEN. Creá un bot con @BotFather y cargá el token en Vercel (server/docs/TELEGRAM_WIRE.md)."
    );
  }
})();

(() => {
  const apiKey = normalizeResendApiKey(process.env.RESEND_API_KEY);
  const from = effectiveResendFromEmailOrDefault();
  const to = (process.env.MARKETPLACE_NOTIFY_EMAIL_TO || "sales@hashrate.space").trim();
  const devConsole =
    process.env.NODE_ENV !== "production" && process.env.MARKETPLACE_EMAIL_DEV_CONSOLE !== "0";
  const badResendKey = Boolean(apiKey && resendApiKeyLooksInvalid(apiKey));
  if (badResendKey) {
    // eslint-disable-next-line no-console
    console.warn(
      "[email] RESEND_API_KEY inválida o mezclada con token de Vercel (no uses re_vcp_…). Creá una clave nueva en https://resend.com/api-keys (solo re_… de Resend)."
    );
  }
  if (apiKey && from && !badResendKey) {
    // eslint-disable-next-line no-console
    console.log(`[email] Avisos marketplace por email: activos (destino: ${to}, desde: ${from}).`);
  } else if (process.env.VERCEL && !apiKey) {
    // eslint-disable-next-line no-console
    console.warn(
      "[email] Vercel: RESEND_API_KEY no está definida — los avisos de «Generar orden» no se enviarán. Configurala en Vercel → Settings → Environment Variables (y RESEND_FROM_EMAIL con un remitente @mail.hashrate.space o @hashrate.space verificado en Resend)."
    );
  } else if (devConsole) {
    // eslint-disable-next-line no-console
    console.log(
      badResendKey
        ? "[email] Avisos marketplace (desarrollo): clave Resend inválida — cada aviso se imprime en consola. Corregí RESEND_API_KEY (solo la clave re_… del dashboard de Resend)."
        : `[email] Avisos marketplace (desarrollo): falta RESEND_API_KEY o RESEND_FROM_EMAIL — cada aviso se imprime en consola (destino sería ${to}). Definí ambos en .env.resend.local (npm run resend:init) o en .env.`
    );
  } else {
    // eslint-disable-next-line no-console
    console.log(
      "[email] Avisos marketplace por email: no configurados. Definí RESEND_API_KEY (y opcional RESEND_FROM_EMAIL) en .env.resend.local o en el .env de la raíz / server/.env; reiniciá el proceso después de guardar."
    );
  }
})();

(() => {
  const token = process.env.CALENDLY_API_TOKEN?.trim();
  if (token) {
    // eslint-disable-next-line no-console
    console.log("[calendly] Agenda de reuniones SGI: activa (API token configurado).");
  } else {
    // eslint-disable-next-line no-console
    console.log(
      "[calendly] Agenda de reuniones SGI: inactiva. Definí CALENDLY_API_TOKEN en .env (token personal en Calendly → Integrations → API & Webhooks)."
    );
  }
})();

if (env.NODE_ENV === "production") {
  if (!env.CORS_ORIGIN?.trim()) {
    console.warn(
      "[seguridad] Definí CORS_ORIGIN en producción (URLs del front separadas por coma) para acotar orígenes permitidos."
    );
  }
}

