/**
 * Llamadas a Gemini solo desde el servidor. La clave sale de GEMINI_API_KEY y no se registra.
 */

const DEFAULT_MODEL = "gemini-3.8-flash";
const MAX_OUTPUT_TOKENS = 8192;

export type ChatMessage = { role: "user" | "assistant"; content: string };

export type MarketSnap = {
  btc: number;
  eh: number;
  dif: number;
  recompensa: number;
};

export type GenerateInput = {
  messages: ChatMessage[];
  json: boolean;
  tools: boolean;
  market: MarketSnap | null;
  signal?: AbortSignal;
};

export type GenerateResult = {
  text: string;
  truncated: boolean;
  sources: { url: string; title: string }[];
  mock: boolean;
};

export function geminiMockEnabled(): boolean {
  if (process.env.NODE_ENV === "production") return false;
  return process.env.GEMINI_MOCK === "1";
}

export function geminiApiKey(): string {
  return (process.env.GEMINI_API_KEY ?? "").trim();
}

export function geminiModel(): string {
  const raw = (process.env.GEMINI_MODEL ?? "").trim();
  return raw || DEFAULT_MODEL;
}

export function geminiReady(): boolean {
  return geminiMockEnabled() || geminiApiKey().length > 0;
}

function lastUserText(messages: ChatMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg?.role === "user") return msg.content;
  }
  return messages.map((m) => m.content).join("\n");
}

function mockText(input: GenerateInput): string {
  const prompt = lastUserText(input.messages);
  if (input.json) {
    if (/Repartí el pedido/i.test(prompt) || /Respondé solo JSON: \[\{"agente"/i.test(prompt)) {
      const after = prompt.split("PEDIDO DEL DUEÑO:")[1]?.trim() || "Pedido de prueba";
      const pedido = after.split(/\n\s*\n/)[0]?.trim() || after;
      return JSON.stringify([{ agente: "vera", tarea: pedido.slice(0, 500), usa: [] }]);
    }
    if (/TEXTO DE .+ PARA REVISAR/i.test(prompt)) {
      return JSON.stringify({ ok: true, problemas: [], texto: "" });
    }
    if (/precio en dólares/i.test(prompt) && /hashrate/i.test(prompt)) {
      return JSON.stringify({ btc: 48888, eh: 928.7, dif: 126.67, fuente: "mock" });
    }
    return JSON.stringify({ ok: true });
  }
  const pedido =
    prompt.split(/\nPEDIDO:\n/).pop()?.split(/\n\s*\n/)[0]?.trim() ||
    prompt.replace(/\s+/g, " ").trim().slice(0, 180);
  return [
    "## Entrega de prueba",
    "",
    "Esta respuesta es simulada porque en este entorno no hay clave de Gemini.",
    "Sirve para comprobar la oficina, la sesión y el límite de uso.",
    "",
    "Cuando la clave esté en el servidor, acá va a aparecer el texto del agente.",
    "",
    pedido ? `Pedido recibido: ${pedido.slice(0, 180)}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function calcular(args: Record<string, unknown>, market: MarketSnap) {
  const n = (v: unknown, d: number, max: number) => {
    const x = v == null || v === "" ? d : Number(v);
    if (!Number.isFinite(x) || x <= 0 || x > max) throw new Error("Valor inválido");
    return x;
  };
  const th = n(args.th, 270, 1e5);
  const watts = n(args.watts, 3800, 1e5);
  const p = n(args.btc_usd, market.btc, 1e8);
  const k = n(args.usd_kwh, 0.078, 5);
  const q = n(args.equipos, 1, 1e6);
  const btcDia = (th / (market.eh * 1e6)) * 144 * market.recompensa * q;
  const kwhMes = (watts / 1000) * 24 * 30.4 * q;
  const ing = btcDia * 30.4 * p;
  const en = kwhMes * k;
  const r = (x: number, d = 2) => +x.toFixed(d);
  return {
    equipos: q,
    th_por_equipo: th,
    watts,
    precio_btc_usd: p,
    tarifa_usd_kwh: k,
    btc_por_mes: r(btcDia * 30.4, 6),
    ingreso_bruto_mes_usd: r(ing),
    energia_mes_usd: r(en),
    resultado_mes_usd: r(ing - en),
    precio_btc_de_empate_usd: Math.round(en / (btcDia * 30.4)),
    aviso: "Estimación con red y precio constantes; no incluye comisión del pool, compra del equipo ni impuestos",
  };
}

type GeminiPart = {
  text?: string;
  functionCall?: { name?: string; args?: Record<string, unknown> };
  functionResponse?: { name: string; response: unknown };
};

type GeminiContent = { role: string; parts: GeminiPart[] };

function toGeminiContents(messages: ChatMessage[]): GeminiContent[] {
  return messages.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));
}

function redact(text: string, key: string): string {
  if (!key) return text;
  return text.split(key).join("[clave]");
}

async function callGemini(
  contents: GeminiContent[],
  input: GenerateInput,
  key: string
): Promise<{ parts: GeminiPart[]; finish: string }> {
  const model = encodeURIComponent(geminiModel());
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const body: Record<string, unknown> = {
    contents,
    generationConfig: {
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      ...(input.json ? { responseMimeType: "application/json" } : {}),
    },
  };
  if (input.tools && input.market) {
    body.tools = [
      {
        functionDeclarations: [
          {
            name: "calcular",
            description:
              "Calcula ingreso bruto, energía, resultado mensual y precio de empate de un minero SHA-256 con los datos de red cargados.",
            parameters: {
              type: "object",
              properties: {
                th: { type: "number", description: "TH/s por equipo" },
                watts: { type: "number" },
                btc_usd: { type: "number", description: "opcional, precio a simular" },
                usd_kwh: { type: "number", description: "opcional, por defecto 0.078" },
                equipos: { type: "number" },
              },
              required: ["th", "watts"],
            },
          },
        ],
      },
    ];
  }

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": key,
    },
    body: JSON.stringify(body),
    signal: input.signal,
  });
  const raw = await res.text();
  if (!res.ok) {
    const safe = redact(raw, key).slice(0, 240);
    if (res.status === 429) {
      const err = new Error("Gemini pidió esperar por el límite de uso.") as Error & { code?: string };
      err.code = "rate_limited";
      throw err;
    }
    const err = new Error(`Gemini no aceptó el pedido (${res.status}). ${safe}`) as Error & { code?: string };
    err.code = "api";
    throw err;
  }
  let parsed: {
    candidates?: { content?: { parts?: GeminiPart[] }; finishReason?: string }[];
    promptFeedback?: { blockReason?: string };
  };
  try {
    parsed = JSON.parse(raw) as typeof parsed;
  } catch {
    const err = new Error("Gemini devolvió una respuesta ilegible.") as Error & { code?: string };
    err.code = "api";
    throw err;
  }
  if (parsed.promptFeedback?.blockReason) {
    const err = new Error("El agente no puede hacer este pedido.") as Error & { code?: string };
    err.code = "refused";
    throw err;
  }
  const cand = parsed.candidates?.[0];
  return { parts: cand?.content?.parts ?? [], finish: cand?.finishReason ?? "" };
}

export async function generateAgenteText(input: GenerateInput): Promise<GenerateResult> {
  if (geminiMockEnabled()) {
    return { text: mockText(input), truncated: false, sources: [], mock: true };
  }
  const key = geminiApiKey();
  if (!key) {
    const err = new Error("La oficina todavía no tiene Gemini configurado en el servidor.") as Error & { code?: string };
    err.code = "sin_config";
    throw err;
  }

  const contents = toGeminiContents(input.messages);
  for (let round = 0; round < 4; round++) {
    const { parts, finish } = await callGemini(contents, input, key);
    const calls = parts.filter((p) => p.functionCall?.name === "calcular");
    if (calls.length && input.tools && input.market) {
      contents.push({ role: "model", parts });
      contents.push({
        role: "user",
        parts: calls.map((c) => {
          let result: unknown;
          try {
            result = calcular(c.functionCall?.args ?? {}, input.market!);
          } catch (e) {
            result = { error: e instanceof Error ? e.message : String(e) };
          }
          return {
            functionResponse: {
              name: "calcular",
              response: result,
            },
          };
        }),
      });
      continue;
    }
    const text = parts
      .map((p) => p.text || "")
      .join("")
      .trim();
    if (!text) {
      const err = new Error("No hubo respuesta.") as Error & { code?: string };
      err.code = "empty_completion";
      throw err;
    }
    return {
      text,
      truncated: finish === "MAX_TOKENS",
      sources: [],
      mock: false,
    };
  }
  const err = new Error("El cálculo no terminó.") as Error & { code?: string };
  err.code = "api";
  throw err;
}
