import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { requireAgentesHashrateAccess } from "../middleware/agentesHashrateAccess.js";
import {
  geminiMockEnabled,
  geminiReady,
  generateAgenteText,
  type ChatMessage,
  type MarketSnap,
} from "../lib/agentesHashrateGemini.js";

export const agentesHashrateRouter = Router();

const staff = [requireAuth, requireRole("admin_a", "admin_b", "operador", "lector"), requireAgentesHashrateAccess] as const;

const minuteLimit = rateLimit({
  windowMs: 60 * 1000,
  max: process.env.NODE_ENV === "production" ? 20 : 80,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `agentes-min-${req.user?.id ?? req.ip ?? "anon"}`,
  message: { error: { message: "Se llegó al límite de uso de la oficina. Probá de nuevo en un minuto.", code: "rate_limited" } },
});

const dayLimit = rateLimit({
  windowMs: 24 * 60 * 60 * 1000,
  max: process.env.NODE_ENV === "production" ? 200 : 800,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `agentes-day-${req.user?.id ?? req.ip ?? "anon"}`,
  message: { error: { message: "Se llegó al límite diario de la oficina. Probá mañana.", code: "rate_limited" } },
});

const MessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(80000),
});

const MarketSchema = z
  .object({
    btc: z.number().positive().max(1e8),
    eh: z.number().positive().max(1e6),
    dif: z.number().positive().max(1e6),
    recompensa: z.number().positive().max(50),
  })
  .nullable()
  .optional();

const BodySchema = z.object({
  messages: z.array(MessageSchema).min(1).max(12),
  json: z.boolean().optional(),
  tools: z.boolean().optional(),
  market: MarketSchema,
});

agentesHashrateRouter.get("/agentes-hashrate/status", ...staff, (_req, res) => {
  res.json({
    ready: geminiReady(),
    mock: geminiMockEnabled(),
    provider: "gemini",
  });
});

agentesHashrateRouter.post("/agentes-hashrate/generate", ...staff, minuteLimit, dayLimit, async (req, res) => {
  const parsed = BodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { message: "Pedido inválido.", code: "api" } });
    return;
  }
  const total = parsed.data.messages.reduce((n, m) => n + m.content.length, 0);
  if (total > 100000) {
    res.status(400).json({ error: { message: "El pedido es demasiado largo.", code: "api" } });
    return;
  }
  if (!geminiReady()) {
    res.status(503).json({
      error: { message: "La oficina todavía no tiene Gemini configurado en el servidor.", code: "sin_config" },
    });
    return;
  }

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 55000);
  req.on("close", () => ctl.abort());
  try {
    const market = (parsed.data.market ?? null) as MarketSnap | null;
    const result = await generateAgenteText({
      messages: parsed.data.messages as ChatMessage[],
      json: Boolean(parsed.data.json),
      tools: Boolean(parsed.data.tools) && Boolean(market),
      market,
      signal: ctl.signal,
    });
    res.json({
      text: result.text,
      truncated: result.truncated,
      sources: result.sources,
      mock: result.mock,
    });
  } catch (e) {
    const code = e && typeof e === "object" && "code" in e ? String((e as { code?: string }).code || "api") : "api";
    const status = code === "rate_limited" ? 429 : code === "sin_config" ? 503 : code === "refused" ? 422 : 502;
    const message =
      code === "rate_limited"
        ? "Se llegó al límite de uso. Probá de nuevo en un rato."
        : code === "sin_config"
          ? "La oficina todavía no tiene Gemini configurado en el servidor."
          : code === "refused"
            ? "El agente no puede hacer este pedido. Probá escribirlo de otra forma."
            : "El servidor no pudo completar el pedido. Probá de nuevo.";
    if (!res.headersSent) res.status(status).json({ error: { message, code } });
  } finally {
    clearTimeout(timer);
  }
});
