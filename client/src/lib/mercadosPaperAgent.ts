import type { BtcTradeSignal } from "./api";
import { parseRoxyOpenKey, rankRoxyBallots, roxyBallotOpenKey } from "./roxyBallot";
import {
  hydrateRoxyFacts,
  hydrateRoxySaid,
  ingestTapeFacts,
  markRoxySpoke,
  pickFreshFact,
  rememberRoxySaid,
  roxyMaySpeak,
  roxyPosHeat,
  roxyNewsBlocksSide,
  roxyNewsConfBump,
  roxySceneKey,
  roxyTooClose,
  type RoxyFact,
} from "./roxyMind";

const FEE = 0.0004;
const MIN_CONF = 68;
const CASH_CAP = 0.92;
const DEFAULT_RISK_PCT = 0.5;
const DEFAULT_SIZE_PCT = 12;
const DEFAULT_T1_PCT = 60;
const HIST = 72;
const FILLS = 48;
const TRADES = 200;
const NOTES = 24;
const LESSONS = 80;
const MAX_OPS_MIN = 1;
const MAX_OPS_MAX = 999;
const DEFAULT_MAX_OPS = 10;
const DEFAULT_MAX_OPS_DAY = 10;
const PRO_DAY_CAP = 3;
const PRO_MAX_OPEN = 1;

export type PaperEvent = {
  kind: "open" | "close" | "scale";
  side: "long" | "short";
  symbol: string;
  reason: string;
  price: number;
  pnl?: number;
  note: string;
};

export type PaperMode = "all" | "spot-long" | "fut-long" | "fut-short";
export type PaperLev = 1 | 2 | 3;
export type PaperVenue = "spot" | "futures";
export type PaperDir = "long" | "short" | "both";

export type PaperPosition = {
  id: string;
  side: "long" | "short";
  symbol: string;
  interval: string;
  qty: number;
  entry: number;
  stop: number;
  t1: number;
  t2: number;
  t1Done: boolean;
  openedAt: number;
  leverage: PaperLev;
  venue: PaperVenue;
  marginUsd: number;
};

export type PaperFill = {
  id: string;
  at: number;
  symbol: string;
  side: "long" | "short";
  action: "open" | "close" | "scale";
  reason: string;
  price: number;
  qty: number;
  pnl?: number;
  note: string;
};

export type PaperTradeStatus = "open" | "closed";

export type PaperTrade = {
  id: string;
  symbol: string;
  side: "long" | "short";
  interval: string;
  qty: number;
  qtyLeft: number;
  entry: number;
  stop: number;
  t1: number;
  t2: number;
  openedAt: number;
  closedAt: number | null;
  exit: number | null;
  exitReason: string | null;
  realizedPnl: number;
  t1Done: boolean;
  t1At: number | null;
  t1Price: number | null;
  t1Pnl: number | null;
  status: PaperTradeStatus;
  leverage: PaperLev;
  venue: PaperVenue;
};

export type PaperStyle = "auto" | "intraday" | "swing";
export type PaperSwingDays = 1 | 2 | 3;
export type PaperUniverse = "ALL" | string;

export type PaperNoteTone = "idle" | "watch" | "open" | "hold" | "adjust" | "close" | "cap" | "pause";

export type PaperNote = {
  id: string;
  at: number;
  tone: PaperNoteTone;
  title: string;
  body: string;
  fingerprint: string;
};

export type PaperSkillId =
  | "risk"
  | "patience"
  | "confluence"
  | "trend"
  | "volume"
  | "cloud"
  | "stop"
  | "scale"
  | "noRevenge"
  | "size"
  | "session"
  | "journal"
  | "charisma";

export const ROXY_SKILL_IDS: PaperSkillId[] = [
  "risk",
  "patience",
  "confluence",
  "trend",
  "volume",
  "cloud",
  "stop",
  "scale",
  "noRevenge",
  "size",
  "session",
  "journal",
  "charisma",
];

export type PaperPairMemory = {
  symbol: string;
  wins: number;
  losses: number;
  pnl: number;
  lastLossAt: number;
  lastWinAt: number;
  coolUntil: number;
  stopStreak: number;
  winStreak: number;
};

export type PaperLesson = {
  id: string;
  at: number;
  symbol: string;
  side: "long" | "short";
  reason: string;
  pnl: number;
  text: string;
  skill: PaperSkillId;
};

export type PaperMind = {
  xp: number;
  charisma: number;
  patience: number;
  discipline: number;
  wit: number;
  skills: Record<PaperSkillId, number>;
  pairs: Record<string, PaperPairMemory>;
  lessons: PaperLesson[];
  lastStopAt: number;
  revengeUntil: number;
  said: string[];
  facts: RoxyFact[];
  newsAt: number;
  coffee: number;
  quietUntil: number;
  lastTalkKey: string;
};

export type PaperBook = {
  v: 2;
  universe: PaperUniverse;
  initialUsd: number;
  cashUsd: number;
  armed: boolean;
  maxOps: number;
  maxOpsDay: number;
  opsUsed: number;
  mode: PaperMode;
  leverage: PaperLev;
  runInterval: string;
  riskPct: number;
  sizePct: number;
  minConf: number;
  t1Pct: number;
  style: PaperStyle;
  swingDays: PaperSwingDays;
  confirms: Record<string, { fire: "buy" | "sell" | "wait"; n: number }>;
  positions: PaperPosition[];
  trades: PaperTrade[];
  fills: PaperFill[];
  notes: PaperNote[];
  equityHist: number[];
  wins: number;
  losses: number;
  peakUsd: number;
  mind: PaperMind;
};

export function clampPaperMaxOps(n: number): number {
  if (!Number.isFinite(n)) return DEFAULT_MAX_OPS;
  return Math.max(MAX_OPS_MIN, Math.min(MAX_OPS_MAX, Math.floor(n)));
}

export function clampPaperMaxOpsDay(n: number): number {
  if (!Number.isFinite(n)) return DEFAULT_MAX_OPS_DAY;
  return Math.max(1, Math.min(99, Math.floor(n)));
}

export function clampPaperLev(n: number): PaperLev {
  if (!Number.isFinite(n)) return 1;
  if (n >= 3) return 3;
  if (n >= 2) return 2;
  return 1;
}

export function clampPaperRiskPct(n: number): number {
  if (!Number.isFinite(n)) return DEFAULT_RISK_PCT;
  return Math.round(Math.max(0.25, Math.min(5, n)) * 4) / 4;
}

export function clampPaperSizePct(n: number): number {
  if (!Number.isFinite(n)) return DEFAULT_SIZE_PCT;
  return Math.round(Math.max(5, Math.min(100, n)));
}

export function clampPaperMinConf(n: number): number {
  if (!Number.isFinite(n)) return MIN_CONF;
  return Math.round(Math.max(50, Math.min(85, n)));
}

export function clampPaperT1Pct(n: number): number {
  if (!Number.isFinite(n)) return DEFAULT_T1_PCT;
  return Math.round(Math.max(25, Math.min(75, n)));
}

export function clampPaperSwingDays(n: number): PaperSwingDays {
  if (!Number.isFinite(n)) return 2;
  if (n >= 3) return 3;
  if (n <= 1) return 1;
  return 2;
}

export function paperMinConfOf(book: PaperBook): number {
  return clampPaperMinConf(book.minConf ?? MIN_CONF);
}

export function normalizePaperStyle(raw: unknown): PaperStyle {
  if (raw === "swing" || raw === "intraday" || raw === "auto") return raw;
  return "auto";
}

export function paperStyleOf(book: Pick<PaperBook, "style"> | { style?: unknown }): PaperStyle {
  const s = normalizePaperStyle(book.style);
  return s === "auto" ? "intraday" : s;
}

type ScalpBand = "ultra" | "fast" | "mid" | "hour" | "context";

function scalpBand(interval: string): ScalpBand {
  const iv = chartInterval(interval);
  if (iv === "1s" || iv === "LIVE" || iv === "1") return "ultra";
  if (iv === "5") return "fast";
  if (iv === "15" || iv === "30") return "mid";
  if (iv === "60") return "hour";
  return "context";
}

function paperAllowsOpen(interval: string, style: PaperStyle): boolean {
  const iv = chartInterval(interval);
  if (style === "swing") {
    return iv === "15" || iv === "30" || iv === "60" || iv === "240" || iv === "D";
  }
  return scalpBand(iv) !== "context";
}

function placePlan(
  sig: BtcTradeSignal,
  side: "long" | "short",
  stopP: number,
  t1R: number,
  t2R: number,
): { stop: number; t1: number; t2: number } {
  const px = sig.price;
  if (side === "long") {
    if (
      sig.bias === "buy" &&
      Number.isFinite(sig.stop) &&
      sig.stop > 0 &&
      sig.stop < px &&
      Number.isFinite(sig.target1) &&
      sig.target1 > px
    ) {
      const t2 =
        Number.isFinite(sig.target2) && sig.target2 > sig.target1
          ? sig.target2
          : sig.target1 + (sig.target1 - px) * 0.7;
      return { stop: sig.stop, t1: sig.target1, t2 };
    }
    const floor = px * (1 - stopP);
    const raw = Number.isFinite(sig.stop) && sig.stop < px ? sig.stop : floor;
    const stop = Math.min(raw, floor);
    const risk = Math.max(px - stop, px * stopP);
    const t1Need = px + risk * t1R;
    const t2Need = px + risk * t2R;
    const t1 = Number.isFinite(sig.target1) && sig.target1 > t1Need ? sig.target1 : t1Need;
    const t2 = Number.isFinite(sig.target2) && sig.target2 > Math.max(t2Need, t1) ? sig.target2 : Math.max(t2Need, t1 + risk * 0.6);
    return { stop, t1, t2 };
  }
  if (
    sig.bias === "sell" &&
    Number.isFinite(sig.stop) &&
    sig.stop > px &&
    Number.isFinite(sig.target1) &&
    sig.target1 > 0 &&
    sig.target1 < px
  ) {
    const t2 =
      Number.isFinite(sig.target2) && sig.target2 < sig.target1 && sig.target2 > 0
        ? sig.target2
        : sig.target1 - (px - sig.target1) * 0.7;
    return { stop: sig.stop, t1: sig.target1, t2 };
  }
  const ceil = px * (1 + stopP);
  const raw = Number.isFinite(sig.stop) && sig.stop > px ? sig.stop : ceil;
  const stop = Math.max(raw, ceil);
  const risk = Math.max(stop - px, px * stopP);
  const t1Need = px - risk * t1R;
  const t2Need = px - risk * t2R;
  const t1 = Number.isFinite(sig.target1) && sig.target1 < t1Need ? sig.target1 : t1Need;
  const t2 = Number.isFinite(sig.target2) && sig.target2 < Math.min(t2Need, t1) ? sig.target2 : Math.min(t2Need, t1 - risk * 0.6);
  return { stop, t1, t2 };
}

function entryPlan(sig: BtcTradeSignal, side: "long" | "short", style: PaperStyle): { stop: number; t1: number; t2: number } {
  const b = scalpBand(sig.interval);
  if (style === "swing") {
    const stopP = b === "context" ? 0.024 : b === "hour" ? 0.018 : 0.012;
    return placePlan(sig, side, stopP, 1.8, 3.2);
  }
  const stopP = b === "ultra" ? 0.0055 : b === "fast" ? 0.009 : b === "mid" ? 0.012 : 0.016;
  return placePlan(sig, side, stopP, 1.6, 2.6);
}

function scalpMaxHoldMs(interval: string): number {
  const b = scalpBand(interval);
  if (b === "ultra") return 25 * 60 * 1000;
  if (b === "fast") return 90 * 60 * 1000;
  if (b === "mid") return 4 * 60 * 60 * 1000;
  return 8 * 60 * 60 * 1000;
}

function uruguayDayKey(ms: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Montevideo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
}

function clampSkill(n: number): number {
  if (!Number.isFinite(n)) return 42;
  return Math.max(1, Math.min(100, Math.round(n * 10) / 10));
}

export function emptyRoxyMind(): PaperMind {
  const skills = {} as Record<PaperSkillId, number>;
  for (const id of ROXY_SKILL_IDS) skills[id] = 42;
  skills.risk = 56;
  skills.patience = 52;
  skills.confluence = 54;
  skills.stop = 50;
  skills.noRevenge = 58;
  skills.journal = 44;
  skills.charisma = 50;
  return {
    xp: 0,
    charisma: 50,
    patience: 52,
    discipline: 54,
    wit: 48,
    skills,
    pairs: {},
    lessons: [],
    lastStopAt: 0,
    revengeUntil: 0,
    said: [],
    facts: [],
    newsAt: 0,
    coffee: 0,
    quietUntil: 0,
    lastTalkKey: "",
  };
}

export function hydrateRoxyMind(raw: unknown): PaperMind {
  const base = emptyRoxyMind();
  if (!raw || typeof raw !== "object") return base;
  const src = raw as Partial<PaperMind>;
  const skills = { ...base.skills };
  if (src.skills && typeof src.skills === "object") {
    for (const id of ROXY_SKILL_IDS) {
      const v = (src.skills as Record<string, unknown>)[id];
      if (typeof v === "number") skills[id] = clampSkill(v);
    }
  }
  const pairs: Record<string, PaperPairMemory> = {};
  if (src.pairs && typeof src.pairs === "object") {
    for (const [symbol, row] of Object.entries(src.pairs)) {
      if (!row || typeof row !== "object") continue;
      const p = row as Partial<PaperPairMemory>;
      pairs[symbol] = {
        symbol,
        wins: Math.max(0, Math.floor(Number(p.wins) || 0)),
        losses: Math.max(0, Math.floor(Number(p.losses) || 0)),
        pnl: Number.isFinite(Number(p.pnl)) ? Number(p.pnl) : 0,
        lastLossAt: Number(p.lastLossAt) || 0,
        lastWinAt: Number(p.lastWinAt) || 0,
        coolUntil: Number(p.coolUntil) || 0,
        stopStreak: Math.max(0, Math.floor(Number(p.stopStreak) || 0)),
        winStreak: Math.max(0, Math.floor(Number(p.winStreak) || 0)),
      };
    }
  }
  const lessons = Array.isArray(src.lessons)
    ? src.lessons
        .filter((l): l is PaperLesson => Boolean(l && typeof l === "object" && typeof (l as PaperLesson).text === "string"))
        .slice(0, LESSONS)
    : [];
  return {
    xp: Math.max(0, Math.floor(Number(src.xp) || 0)),
    charisma: clampSkill(src.charisma ?? base.charisma),
    patience: clampSkill(src.patience ?? base.patience),
    discipline: clampSkill(src.discipline ?? base.discipline),
    wit: clampSkill(src.wit ?? base.wit),
    skills,
    pairs,
    lessons,
    lastStopAt: Number(src.lastStopAt) || 0,
    revengeUntil: Number(src.revengeUntil) || 0,
    said: hydrateRoxySaid((src as { said?: unknown }).said),
    facts: hydrateRoxyFacts((src as { facts?: unknown }).facts),
    newsAt: Number((src as { newsAt?: unknown }).newsAt) || 0,
    coffee: Math.max(0, Math.floor(Number((src as { coffee?: unknown }).coffee) || 0)),
    quietUntil: Number((src as { quietUntil?: unknown }).quietUntil) || 0,
    lastTalkKey: String((src as { lastTalkKey?: unknown }).lastTalkKey || ""),
  };
}

function pairMem(mind: PaperMind, symbol: string): PaperPairMemory {
  const cur = mind.pairs[symbol];
  if (cur) return cur;
  const fresh: PaperPairMemory = {
    symbol,
    wins: 0,
    losses: 0,
    pnl: 0,
    lastLossAt: 0,
    lastWinAt: 0,
    coolUntil: 0,
    stopStreak: 0,
    winStreak: 0,
  };
  mind.pairs[symbol] = fresh;
  return fresh;
}

function bumpSkill(mind: PaperMind, id: PaperSkillId, d: number): void {
  mind.skills[id] = clampSkill((mind.skills[id] ?? 42) + d);
}

function pushLesson(mind: PaperMind, lesson: Omit<PaperLesson, "id">): void {
  mind.lessons = [{ ...lesson, id: `${lesson.at}-${Math.random().toString(16).slice(2, 8)}` }, ...mind.lessons].slice(0, LESSONS);
}

function applyRoxyLearn(book: PaperBook, events: PaperEvent[], now: number): void {
  const mind = book.mind;
  for (const ev of events) {
    const pair = pairMem(mind, ev.symbol);
    const name = ev.symbol.replace(/USDT$/i, "");
    if (ev.kind === "open") {
      mind.xp += 2;
      bumpSkill(mind, "confluence", 0.25);
      bumpSkill(mind, "session", 0.15);
      bumpSkill(mind, "journal", 0.2);
      pushLesson(mind, {
        at: now,
        symbol: ev.symbol,
        side: ev.side,
        reason: "open",
        pnl: 0,
        skill: "confluence",
        text: `Entrada ${ev.side === "long" ? "larga" : "corta"} en ${name}. Plan escrito: stop primero, sin improvisar el tamaño.`,
      });
    } else if (ev.kind === "scale") {
      mind.xp += 4;
      mind.charisma = clampSkill(mind.charisma + 0.35);
      bumpSkill(mind, "scale", 0.7);
      bumpSkill(mind, "risk", 0.35);
      pair.pnl += ev.pnl ?? 0;
      pushLesson(mind, {
        at: now,
        symbol: ev.symbol,
        side: ev.side,
        reason: "t1",
        pnl: ev.pnl ?? 0,
        skill: "scale",
        text: `T1 en ${name}: cobré parcial y moví el stop a la entrada. El trade ya no me puede devolver al mismo riesgo.`,
      });
    } else {
      const pnl = ev.pnl ?? 0;
      pair.pnl += pnl;
      mind.xp += pnl >= 0 ? 6 : 5;
      bumpSkill(mind, "journal", 0.4);
      if (ev.reason === "stop" || pnl < 0) {
        pair.losses += 1;
        pair.stopStreak += 1;
        pair.winStreak = 0;
        pair.lastLossAt = now;
        mind.lastStopAt = now;
        mind.revengeUntil = now + 12 * 60_000;
        pair.coolUntil = now + (pair.stopStreak >= 2 ? 2 * 60 * 60_000 : 45 * 60_000);
        mind.patience = clampSkill(mind.patience + 0.8);
        mind.discipline = clampSkill(mind.discipline + 1.1);
        mind.wit = clampSkill(mind.wit + 0.25);
        bumpSkill(mind, "stop", 1.1);
        bumpSkill(mind, "noRevenge", 1.2);
        bumpSkill(mind, "patience", 0.9);
        bumpSkill(mind, "risk", 0.5);
        pushLesson(mind, {
          at: now,
          symbol: ev.symbol,
          side: ev.side,
          reason: ev.reason,
          pnl,
          skill: "noRevenge",
          text:
            ev.reason === "stop"
              ? `Stop en ${name} (${pnl >= 0 ? "+" : ""}${pnl.toFixed(2)} USD). Error registrado: no revancha en el mismo par. Enfriamiento ${pair.stopStreak >= 2 ? "2h" : "45m"}.`
              : `Cierre en rojo en ${name}. Anoto el error y subo el listón; no persigo el mismo movimiento.`,
        });
      } else {
        pair.wins += 1;
        pair.winStreak += 1;
        pair.stopStreak = 0;
        pair.lastWinAt = now;
        mind.charisma = clampSkill(mind.charisma + 0.7);
        mind.wit = clampSkill(mind.wit + 0.4);
        bumpSkill(mind, "trend", ev.reason === "t2" ? 0.9 : 0.45);
        bumpSkill(mind, "charisma", 0.5);
        bumpSkill(mind, "cloud", 0.2);
        pushLesson(mind, {
          at: now,
          symbol: ev.symbol,
          side: ev.side,
          reason: ev.reason,
          pnl,
          skill: ev.reason === "t2" ? "trend" : "scale",
          text: `Cierre a favor en ${name} (${pnl >= 0 ? "+" : ""}${pnl.toFixed(2)} USD) por ${ev.reason}. Lo que funcionó: dejar correr el plan, no el ego.`,
        });
      }
    }
  }
  const afterStop = events.some(
    (ev) => ev.kind === "close" && (ev.reason === "stop" || (ev.pnl ?? 0) < 0),
  );
  mind.quietUntil = now + (afterStop ? 18 * 60_000 : 6 * 60_000);
}

export function roxyAllowsEntry(book: PaperBook, symbol: string, confidence: number, now = Date.now()): boolean {
  const mind = book.mind ?? emptyRoxyMind();
  const pair = mind.pairs[symbol];
  const floor = paperMinConfOf(book);
  if (mind.revengeUntil > now) {
    const last = mind.lessons[0];
    if (last && last.symbol === symbol && (last.reason === "stop" || last.pnl < 0)) return false;
  }
  if (pair && pair.coolUntil > now && confidence < Math.min(88, floor + 14)) return false;
  if (pair && pair.stopStreak >= 3 && confidence < Math.min(88, floor + 10)) return false;
  return true;
}

export function paperEntryFloor(book: PaperBook, symbol: string, now = Date.now()): number {
  let floor = paperMinConfOf(book);
  const mind = book.mind ?? emptyRoxyMind();
  const pair = mind.pairs[symbol];
  const patience = mind.patience ?? 50;
  floor += Math.round((patience - 50) / 20);
  if (pair?.coolUntil && pair.coolUntil > now) floor += 6;
  if ((pair?.stopStreak ?? 0) >= 2) floor += 4;
  if ((pair?.winStreak ?? 0) >= 3) floor -= 1;
  return Math.max(50, Math.min(88, floor));
}

export function normalizePaperMode(raw: unknown): PaperMode {
  if (raw === "spot-long" || raw === "fut-long" || raw === "fut-short" || raw === "all") return raw;
  return "all";
}

function chartInterval(interval: string): string {
  const x = String(interval || "").trim();
  const map: Record<string, string> = {
    LIVE: "1s",
    "1m": "1",
    "5m": "5",
    "15m": "15",
    "30m": "30",
    "1h": "60",
    "4h": "240",
    "1d": "D",
    "1D": "D",
  };
  return map[x] ?? x;
}

export function normalizePaperRunInterval(raw: unknown): string {
  const iv = chartInterval(String(raw ?? "").trim());
  if (iv === "1s" || iv === "1" || iv === "5" || iv === "15" || iv === "30" || iv === "60" || iv === "240" || iv === "D") {
    return iv;
  }
  return "60";
}

/** Timeframe Roxy usa para operar 24/7. No sigue el gráfico que mira el usuario. */
export function roxyWorkInterval(book: Pick<PaperBook, "style" | "runInterval">): string {
  const style = paperStyleOf(book);
  const iv = normalizePaperRunInterval(book.runInterval);
  if (style === "swing") {
    if (iv === "15" || iv === "30" || iv === "60" || iv === "240" || iv === "D") return iv;
    return "240";
  }
  if (iv === "1s" || iv === "1" || iv === "5" || iv === "15" || iv === "30" || iv === "60") return iv;
  return "15";
}

export function paperVenueOf(mode: PaperMode): PaperVenue {
  return mode === "spot-long" ? "spot" : "futures";
}

export function paperDirOf(mode: PaperMode): PaperDir {
  if (mode === "fut-short") return "short";
  if (mode === "all") return "both";
  return "long";
}

export function composePaperMode(venue: PaperVenue, dir: PaperDir): PaperMode {
  if (venue === "spot") return "spot-long";
  if (dir === "short") return "fut-short";
  if (dir === "long") return "fut-long";
  return "all";
}

export function paperEffectiveLev(mode: PaperMode, leverage: PaperLev): PaperLev {
  return mode === "spot-long" ? 1 : clampPaperLev(leverage);
}

export function paperAllowsSide(mode: PaperMode, side: "long" | "short"): boolean {
  if (mode === "fut-short") return side === "short";
  if (mode === "spot-long" || mode === "fut-long") return side === "long";
  return true;
}

export function emptyPaperBook(
  initialUsd = 10_000,
  universe: PaperUniverse = "ALL",
  maxOps = DEFAULT_MAX_OPS,
  mode: PaperMode = "all",
  leverage: PaperLev = 1,
): PaperBook {
  const cash = Math.max(100, initialUsd);
  const md = normalizePaperMode(mode);
  return {
    v: 2,
    universe,
    initialUsd: cash,
    cashUsd: cash,
    armed: true,
    maxOps: clampPaperMaxOps(maxOps),
    maxOpsDay: DEFAULT_MAX_OPS_DAY,
    opsUsed: 0,
    mode: md,
    leverage: paperEffectiveLev(md, leverage),
    runInterval: "60",
    riskPct: DEFAULT_RISK_PCT,
    sizePct: DEFAULT_SIZE_PCT,
    minConf: MIN_CONF,
    t1Pct: DEFAULT_T1_PCT,
    style: "intraday" as PaperStyle,
    swingDays: 2 as PaperSwingDays,
    confirms: {},
    positions: [],
    trades: [],
    fills: [],
    notes: [],
    equityHist: [cash],
    wins: 0,
    losses: 0,
    peakUsd: cash,
    mind: emptyRoxyMind(),
  };
}

export function paperStorageKey(userId: number): string {
  return `hrs_paper_v2_${userId}`;
}

function migrateV1(userId: number): PaperBook | null {
  try {
    const prefix = `hrs_paper_v1_${userId}_`;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(prefix)) continue;
      const parsed = JSON.parse(localStorage.getItem(k) ?? "") as {
        v?: number;
        cashUsd?: number;
        initialUsd?: number;
        armed?: boolean;
        position?: PaperPosition | null;
        fills?: PaperFill[];
        equityHist?: number[];
        wins?: number;
        losses?: number;
        peakUsd?: number;
      };
      if (!parsed || !Number.isFinite(parsed.cashUsd)) continue;
      const cash = Number(parsed.cashUsd);
      const pos = parsed.position ?? null;
      const trades = pos ? [tradeFromPosition(pos)] : [];
      return {
        ...emptyPaperBook(parsed.initialUsd ?? cash, pos?.symbol ?? "ALL"),
        cashUsd: cash,
        armed: parsed.armed !== false,
        opsUsed: pos ? 1 : 0,
        positions: pos ? [pos] : [],
        trades,
        fills: (parsed.fills ?? []).map((f) => ({ ...f, symbol: f.symbol || pos?.symbol || "" })),
        equityHist: parsed.equityHist ?? [cash],
        wins: parsed.wins ?? 0,
        losses: parsed.losses ?? 0,
        peakUsd: parsed.peakUsd ?? cash,
      };
    }
  } catch {
    /* ignore */
  }
  return null;
}

function tradeFromPosition(pos: PaperPosition): PaperTrade {
  return {
    id: pos.id,
    symbol: pos.symbol,
    side: pos.side,
    interval: pos.interval,
    qty: pos.qty,
    qtyLeft: pos.qty,
    entry: pos.entry,
    stop: pos.stop,
    t1: pos.t1,
    t2: pos.t2,
    openedAt: pos.openedAt,
    closedAt: null,
    exit: null,
    exitReason: null,
    realizedPnl: 0,
    t1Done: pos.t1Done,
    t1At: null,
    t1Price: null,
    t1Pnl: null,
    status: "open",
    leverage: pos.leverage ?? 1,
    venue: pos.venue ?? (pos.side === "short" ? "futures" : "spot"),
  };
}

function normalizeTrade(raw: Partial<PaperTrade>, fallback?: PaperPosition): PaperTrade | null {
  const id = raw.id || fallback?.id;
  const symbol = raw.symbol || fallback?.symbol;
  if (!id || !symbol) return null;
  const openedAt = raw.openedAt ?? fallback?.openedAt ?? Date.now();
  const qty = raw.qty ?? fallback?.qty ?? 0;
  const status: PaperTradeStatus = raw.status === "closed" || raw.closedAt ? "closed" : "open";
  return {
    id,
    symbol,
    side: raw.side === "short" || fallback?.side === "short" ? "short" : "long",
    interval: raw.interval || fallback?.interval || "",
    qty,
    qtyLeft: status === "closed" ? 0 : (raw.qtyLeft ?? fallback?.qty ?? qty),
    entry: raw.entry ?? fallback?.entry ?? 0,
    stop: raw.stop ?? fallback?.stop ?? 0,
    t1: raw.t1 ?? fallback?.t1 ?? 0,
    t2: raw.t2 ?? fallback?.t2 ?? 0,
    openedAt,
    closedAt: raw.closedAt ?? null,
    exit: raw.exit ?? null,
    exitReason: raw.exitReason ?? null,
    realizedPnl: Number.isFinite(raw.realizedPnl) ? Number(raw.realizedPnl) : 0,
    t1Done: Boolean(raw.t1Done ?? fallback?.t1Done),
    t1At: raw.t1At ?? null,
    t1Price: raw.t1Price ?? null,
    t1Pnl: Number.isFinite(raw.t1Pnl) ? Number(raw.t1Pnl) : null,
    status,
    leverage: clampPaperLev(raw.leverage ?? fallback?.leverage ?? 1),
    venue: raw.venue ?? fallback?.venue ?? (raw.side === "short" || fallback?.side === "short" ? "futures" : "spot"),
  };
}

export function hydratePaperBook(parsed: Partial<PaperBook> & { v?: number }): PaperBook | null {
  if (parsed?.v !== 2 || !Number.isFinite(parsed.cashUsd)) return null;
  const positions = parsed.positions ?? [];
  let trades = (parsed.trades ?? []).map((t) => normalizeTrade(t)).filter((t): t is PaperTrade => Boolean(t));
  for (const pos of positions) {
    if (!trades.some((t) => t.id === pos.id)) trades = [tradeFromPosition(pos), ...trades];
  }
  const opsUsed = Number.isFinite(parsed.opsUsed) ? Math.max(0, Math.floor(parsed.opsUsed as number)) : trades.length;
  const mode = normalizePaperMode(parsed.mode);
  const positionsHydrated = positions.map((p) => {
    const lev = clampPaperLev(p.leverage ?? 1);
    const venue = p.venue ?? (p.side === "short" ? "futures" : paperVenueOf(mode));
    const marginUsd =
      Number.isFinite(p.marginUsd) && (p.marginUsd as number) > 0
        ? Number(p.marginUsd)
        : Math.abs(p.qty) * p.entry / lev;
    return { ...p, leverage: lev, venue, marginUsd };
  });
  return {
    ...emptyPaperBook(parsed.initialUsd, parsed.universe, parsed.maxOps, mode, parsed.leverage),
    ...parsed,
    mode,
    leverage: paperEffectiveLev(mode, parsed.leverage ?? 1),
    runInterval: normalizePaperRunInterval(parsed.runInterval),
    riskPct: clampPaperRiskPct(parsed.riskPct ?? DEFAULT_RISK_PCT),
    sizePct: clampPaperSizePct(parsed.sizePct ?? DEFAULT_SIZE_PCT),
    minConf: clampPaperMinConf(parsed.minConf ?? MIN_CONF),
    t1Pct: clampPaperT1Pct(parsed.t1Pct ?? DEFAULT_T1_PCT),
    style: normalizePaperStyle(parsed.style),
    swingDays: clampPaperSwingDays((parsed as { swingDays?: unknown }).swingDays as number),
    maxOps: clampPaperMaxOps(parsed.maxOps ?? DEFAULT_MAX_OPS),
    maxOpsDay: clampPaperMaxOpsDay(parsed.maxOpsDay ?? DEFAULT_MAX_OPS_DAY),
    opsUsed,
    positions: positionsHydrated,
    trades: trades.slice(0, TRADES),
    confirms: parsed.confirms ?? {},
    fills: parsed.fills ?? [],
    notes: Array.isArray(parsed.notes) ? parsed.notes.slice(0, NOTES) : [],
    mind: hydrateRoxyMind(parsed.mind),
  };
}

export function loadPaperBook(userId: number): PaperBook {
  try {
    const raw = localStorage.getItem(paperStorageKey(userId));
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PaperBook> & { v?: number };
      const hydrated = hydratePaperBook(parsed);
      if (hydrated) return hydrated;
    }
    return migrateV1(userId) ?? emptyPaperBook();
  } catch {
    return emptyPaperBook();
  }
}

export function savePaperBook(userId: number, book: PaperBook): void {
  try {
    localStorage.setItem(paperStorageKey(userId), JSON.stringify(book));
  } catch {
    /* quota */
  }
}

export function paperEquity(book: PaperBook, marks: Record<string, number>): number {
  let eq = book.cashUsd;
  for (const p of book.positions) {
    const px = marks[p.symbol] ?? p.entry;
    const lev = clampPaperLev(p.leverage ?? 1);
    const margin = Number.isFinite(p.marginUsd) && p.marginUsd > 0 ? p.marginUsd : Math.abs(p.qty) * p.entry / lev;
    eq += margin + p.qty * (px - p.entry);
  }
  return eq;
}

export function paperOpsLeft(book: PaperBook): number {
  return Math.max(0, book.maxOps - book.opsUsed);
}

export function paperAtOpsCap(book: PaperBook): boolean {
  return book.opsUsed >= book.maxOps;
}

export function paperUtcDayStart(ms = Date.now()): number {
  const key = uruguayDayKey(ms);
  const [y, m, d] = key.split("-").map(Number);
  return Date.UTC(y!, (m ?? 1) - 1, d ?? 1, 3, 0, 0);
}

export function paperOpsToday(book: PaperBook, now = Date.now()): number {
  const start = paperUtcDayStart(now);
  const seen = new Set<string>();
  for (const t of book.trades) {
    if (t.openedAt >= start) seen.add(t.id);
  }
  return seen.size;
}

export function paperAtDayCap(book: PaperBook, now = Date.now()): boolean {
  const cap = Math.min(PRO_DAY_CAP, clampPaperMaxOpsDay(book.maxOpsDay ?? DEFAULT_MAX_OPS_DAY));
  return paperOpsToday(book, now) >= cap;
}

export function paperCanOpen(book: PaperBook, now = Date.now()): boolean {
  if (paperAtOpsCap(book) || paperAtDayCap(book, now)) return false;
  const live = book.positions.filter((p) => !p.t1Done);
  if (live.length >= PRO_MAX_OPEN) return false;
  if (book.positions.length >= 2) return false;
  return true;
}

export type PaperAlertLight = "red" | "yellow" | "green";

export type PaperEntryAlert = {
  light: PaperAlertLight;
  score: number;
  intent: "buy" | "sell" | "none";
  headline: string;
  detail: string;
  symbol: string;
};

export function paperViewSignals(book: PaperBook, signals: BtcTradeSignal[]): BtcTradeSignal[] {
  if (book.universe === "ALL") return signals;
  return signals.filter((s) => s.symbol === book.universe || book.positions.some((p) => p.symbol === s.symbol));
}

/** Señales del menú: solo lo que el usuario marcó (Todas o una moneda). */
export function paperMenuSignals(book: PaperBook, signals: BtcTradeSignal[]): BtcTradeSignal[] {
  if (book.universe === "ALL") return signals;
  return signals.filter((s) => s.symbol === book.universe);
}

export function paperMenuBook(book: PaperBook): PaperBook {
  if (book.universe === "ALL") return book;
  return {
    ...book,
    positions: book.positions.filter((p) => p.symbol === book.universe),
  };
}

export function roxyVotedTrade(
  book: PaperBook,
  signals: BtcTradeSignal[],
): { sig: BtcTradeSignal; side: "long" | "short"; name: string } | null {
  const view = paperViewSignals(book, signals);
  const ballots = rankRoxyBallots(view, book.mind?.facts);
  const lead = ballots.find((b) => b.lead && b.pick !== "wait");
  if (!lead || lead.pick === "wait") return null;
  const sig = view.find((s) => s.symbol === lead.symbol);
  if (!sig) return null;
  if (!paperAllowsSide(normalizePaperMode(book.mode), lead.pick)) return null;
  return { sig, side: lead.pick, name: lead.name };
}

export function paperEntryAlert(book: PaperBook, signals: BtcTradeSignal[]): PaperEntryAlert {
  const voted = roxyVotedTrade(book, signals);
  const idle: PaperEntryAlert = {
    light: "red",
    score: 0,
    intent: "none",
    headline: "No va a comprar",
    detail: "Todavía no hay lectura.",
    symbol: "",
  };

  if (!book.armed) {
    return { ...idle, headline: "No va a comprar", detail: "Roxy está en OFF." };
  }
  if (paperAtOpsCap(book) && !book.positions.length) {
    return { ...idle, detail: "Llegó al tope de operaciones del presupuesto." };
  }
  if (paperAtDayCap(book) && !book.positions.length) {
    return { ...idle, detail: "Llegó al tope de operaciones del día." };
  }
  if (!voted) {
    return { ...idle, detail: "La votación aún no elige un par." };
  }

  const sig = voted.sig;
  const side = voted.side === "long" ? "buy" : "sell";
  const need = neededConfirm(sig.interval, paperStyleOf(book));
  const c = book.confirms[sig.symbol];
  const n = c && c.fire === side ? c.n : sig.bias === side ? 1 : 0;
  const align = Math.max(0, Math.min(100, sig.confidence));
  const confPart = (Math.min(n, need) / need) * 100;
  let score = align * 0.55 + confPart * 0.45;
  if (sig.bias !== side) score *= 0.55;
  if (align < paperMinConfOf(book)) score = Math.min(score, 58);
  if (side === "buy" && sig.rsi >= 76) score = Math.min(score, 38);
  if (side === "sell" && sig.rsi <= 24) score = Math.min(score, 38);
  score = Math.round(Math.max(0, Math.min(100, score)));

  if (book.positions.some((p) => p.symbol === sig.symbol)) {
    const pos = book.positions.find((p) => p.symbol === sig.symbol)!;
    return {
      light: "yellow",
      score,
      intent: pos.side === "long" ? "buy" : "sell",
      headline: pos.side === "long" ? "Ya compró · gestiona" : "Ya vendió · gestiona",
      detail: `${voted.name}: no abre otra hasta cerrar.`,
      symbol: sig.symbol,
    };
  }

  const name = voted.name;
  const intent = side;
  let headline = "No va a comprar";
  let detail = `${name}: gana la votación, todavía sin disparo. Indicador ${score}.`;
  if (intent === "buy") {
    if (score >= 80) {
      headline = "Por comprar";
      detail = `${name}: gana la votación (largo). Indicador ${score}.`;
    } else if (score >= 55) {
      headline = "Casi compra";
      detail = `${name}: gana la votación, armando velas. Indicador ${score}.`;
    }
  } else if (score >= 80) {
    headline = "Por vender";
    detail = `${name}: gana la votación (corto). Indicador ${score}.`;
  } else if (score >= 55) {
    headline = "Casi vende";
    detail = `${name}: gana la votación, armando venta. Indicador ${score}.`;
  }
  return {
    light: score >= 80 ? "green" : score >= 55 ? "yellow" : "red",
    score,
    intent,
    headline,
    detail,
    symbol: sig.symbol,
  };
}

export type PaperPrep = {
  pct: number;
  stage: string;
  symbol: string;
  intent: "buy" | "sell" | "none" | "hold";
};

export function paperPrepProcess(book: PaperBook, signals: BtcTradeSignal[]): PaperPrep {
  const mode = normalizePaperMode(book.mode);
  const minC = paperMinConfOf(book);
  const style = paperStyleOf(book);
  const view =
    book.universe === "ALL"
      ? signals
      : signals.filter((s) => s.symbol === book.universe || book.positions.some((p) => p.symbol === s.symbol));

  if (!book.armed) return { pct: 0, stage: "Pausada · no prepara", symbol: "", intent: "none" };
  if (paperAtOpsCap(book) && !book.positions.length) {
    return { pct: 0, stage: "Tope de presupuesto · no hay próxima op", symbol: "", intent: "none" };
  }
  if (paperAtDayCap(book) && !book.positions.length) {
    return { pct: 0, stage: "Tope del día · espera mañana", symbol: "", intent: "none" };
  }
  if (book.positions.length) {
    const p = book.positions[0]!;
    return {
      pct: 100,
      stage: p.t1Done ? `Gestionando ${p.symbol.replace("USDT", "")} · T1 hecho, corre a T2` : `En operación ${p.symbol.replace("USDT", "")} · stop y T1 activos`,
      symbol: p.symbol,
      intent: "hold",
    };
  }
  if (!view.length) return { pct: 1, stage: "Esperando lectura", symbol: "", intent: "none" };

  const voted = roxyVotedTrade(book, view);
  let best = { pct: 1, symbol: "", intent: "none" as "buy" | "sell" | "none", stage: "Mirando el tablero" };
  const ranked = voted ? [voted.sig, ...view.filter((s) => s.symbol !== voted.sig.symbol)] : view;
  for (const sig of ranked) {
    const voteSide = voted && voted.sig.symbol === sig.symbol ? (voted.side === "long" ? "buy" : "sell") : null;
    const side: "buy" | "sell" | null =
      voteSide ?? (sig.bias === "buy" || sig.bias === "sell" ? sig.bias : null);
    if (!side) continue;
    if (!paperAllowsSide(mode, side === "buy" ? "long" : "short")) continue;
    const need = voteSide ? 1 : Math.max(1, neededConfirm(sig.interval, style));
    const c = book.confirms[sig.symbol];
    const n = c && c.fire === side ? c.n : 0;
    const align = Math.max(0, Math.min(1, sig.confidence / minC));
    const confs = Math.max(0, Math.min(1, n / need));
    const rsiOk = side === "buy" ? sig.rsi < 82 : sig.rsi > 18;
    const cloudOk = side === "buy" ? sig.ichiCloud !== "below" : sig.ichiCloud !== "above";
    const volOk = !Number.isFinite(sig.volRatio) || (sig.volRatio ?? 1) >= 0.68;
    const filters = (rsiOk ? 0.34 : 0) + (cloudOk ? 0.34 : 0) + (volOk ? 0.32 : 0);
    let pct = Math.round(align * 42 + confs * 40 + filters * 18);
    if (voteSide) pct = Math.max(pct, 70);
    if (!rsiOk) pct = Math.min(pct, 72);
    if (align >= 1 && confs >= 1 && rsiOk && volOk) pct = 100;
    pct = Math.max(1, Math.min(100, pct));
    if (pct > best.pct) {
      let stage = "Leyendo mercado";
      if (pct >= 100) stage = `Lista · ${side === "buy" ? "compra" : "venta"} ${sig.symbol.replace("USDT", "")}`;
      else if (pct >= 82) stage = "Filtros finales · un paso de ejecutar";
      else if (pct >= 61) stage = voteSide ? `Votación lista · ${sig.symbol.replace("USDT", "")}` : `Confirmando velas ${Math.min(n, need)}/${need}`;
      else if (pct >= 41) stage = `Alineación ${sig.confidence.toFixed(0)}% (piso ${minC}%)`;
      else if (pct >= 21) stage = `Armando sesgo de ${side === "buy" ? "compra" : "venta"}`;
      best = { pct, symbol: sig.symbol, intent: side, stage };
    }
  }
  if (best.intent === "none") {
    return { pct: Math.max(1, Math.min(18, view.length ? 8 : 1)), stage: "Sin sesgo limpio · espera", symbol: "", intent: "none" };
  }
  return best;
}

function ivShort(iv: string): string {
  const x = chartInterval(iv);
  const m: Record<string, string> = {
    "1s": "1s",
    "1": "1m",
    "5": "5m",
    "15": "15m",
    "30": "30m",
    "60": "1h",
    "240": "4h",
    D: "1D",
  };
  return m[x] ?? (iv || "—");
}

export type RoxyLiveChip = {
  id: string;
  label: string;
  tone: "buy" | "sell" | "wait";
};

export type RoxyLiveRow = {
  symbol: string;
  name: string;
  bias: "buy" | "sell" | "wait";
  confidence: number;
  confirm: string;
  price: number;
  hot: boolean;
  chips: RoxyLiveChip[];
};

function liveChipsOf(s: BtcTradeSignal): RoxyLiveChip[] {
  const ck = (id: string) => s.checks?.find((c) => c.id === id);
  const tone = (id: string, fallback: RoxyLiveChip["tone"]): RoxyLiveChip["tone"] => {
    const b = ck(id)?.bias;
    return b === "buy" || b === "sell" || b === "wait" ? b : fallback;
  };
  const ema200Tone: RoxyLiveChip["tone"] = Number.isFinite(s.ema200) ? (s.price > s.ema200 ? "buy" : "sell") : "wait";
  const emaCrossTone: RoxyLiveChip["tone"] = s.ema25 > s.ema50 ? "buy" : "sell";
  const macdTone: RoxyLiveChip["tone"] = s.macdHist > 0 ? "buy" : s.macdHist < 0 ? "sell" : "wait";
  const stTone: RoxyLiveChip["tone"] = s.supertrendDir === 1 ? "buy" : "sell";
  const psarTone: RoxyLiveChip["tone"] = s.psarDir === 1 ? "buy" : "sell";
  const rsiTone: RoxyLiveChip["tone"] = s.rsi <= 32 ? "buy" : s.rsi >= 72 ? "sell" : tone("rsi", "wait");
  const vol = Number.isFinite(s.volRatio) ? s.volRatio! : 1;
  return [
    { id: "plan", label: s.bias === "buy" ? "Plan Long" : s.bias === "sell" ? "Plan Short" : "Plan Wait", tone: s.bias },
    { id: "align", label: `${s.confidence.toFixed(0)}%`, tone: s.bias },
    { id: "rsi", label: `RSI ${s.rsi.toFixed(0)}`, tone: rsiTone },
    { id: "macd", label: "MACD", tone: tone("macd", macdTone) },
    { id: "supertrend", label: "SuperT", tone: tone("supertrend", stTone) },
    { id: "ema200", label: "EMA 200", tone: tone("ema200", ema200Tone) },
    { id: "ema-cross", label: "EMA 25/50", tone: tone("ema-cross", emaCrossTone) },
    { id: "ichimoku", label: "Ichimoku", tone: tone("ichimoku", s.ichiCloud === "above" ? "buy" : s.ichiCloud === "below" ? "sell" : "wait") },
    { id: "renko", label: "Renko", tone: tone("renko", "wait") },
    { id: "fib", label: "Fib", tone: tone("fib", "wait") },
    { id: "divergence", label: "Diverg.", tone: tone("divergence", "wait") },
    { id: "psar", label: "PSAR", tone: tone("psar", psarTone) },
    { id: "jerry", label: "Jerry", tone: tone("jerry", "wait") },
    { id: "bollinger", label: "Bollinger", tone: tone("bollinger", "wait") },
    { id: "volume", label: "Volumen", tone: tone("volume", vol >= 1.15 ? (s.bias === "sell" ? "sell" : "buy") : "wait") },
    { id: "zigzag", label: "ZigZag", tone: tone("zigzag", s.zigzagLast?.kind === "low" ? "buy" : "sell") },
  ];
}

export type RoxyLiveDesk = {
  doing: string;
  seeing: string;
  thinking: string;
  news: string;
  chart: string;
  tf: string;
  rows: RoxyLiveRow[];
};

export function roxyLiveDesk(book: PaperBook, signals: BtcTradeSignal[], now = Date.now()): RoxyLiveDesk {
  const style = paperStyleOf(book);
  const minC = paperMinConfOf(book);
  const view =
    book.universe === "ALL"
      ? signals
      : signals.filter((s) => s.symbol === book.universe || book.positions.some((p) => p.symbol === s.symbol));
  const ranked = [...view].sort((a, b) => b.confidence - a.confidence);
  const ballots = rankRoxyBallots(view, book.mind?.facts);
  const voteLead = ballots.find((b) => b.lead);
  const tf = ivShort(ranked[0]?.interval || book.runInterval || "");
  const rows: RoxyLiveRow[] = ranked.map((s) => {
    const need = neededConfirm(s.interval, style);
    const c = book.confirms[s.symbol];
    const n = c && (c.fire === "buy" || c.fire === "sell") && c.fire === s.bias ? Math.min(c.n, need) : 0;
    return {
      symbol: s.symbol,
      name: s.symbol.replace(/USDT$/i, ""),
      bias: s.bias,
      confidence: s.confidence,
      confirm: s.bias === "wait" ? "sin disparo" : `${n}/${need} velas`,
      price: s.price,
      hot: false,
      chips: liveChipsOf(s),
    };
  });
  const focus =
    (voteLead && view.find((s) => s.symbol === voteLead.symbol)) || ranked[0] || null;
  if (focus) {
    const row = rows.find((r) => r.symbol === focus.symbol);
    if (row) row.hot = true;
  }

  let doing = `${view.length || 0} pares · ${tf}`;
  if (!book.armed) doing = "Pausada · no disparo";
  else if (paperAtOpsCap(book) && !book.positions.length) doing = "Tope · solo observo";
  else if (paperAtDayCap(book) && !book.positions.length) doing = "Tope del día";
  else if (book.positions.length) {
    const p = book.positions[0]!;
    doing = p.t1Done
      ? `${p.symbol.replace(/USDT$/i, "")} · trail a T2`
      : `${p.symbol.replace(/USDT$/i, "")} · stop y T1`;
  } else if (voteLead && voteLead.pick !== "wait") {
    doing = `Voto ${voteLead.name} ${voteLead.pick === "long" ? "LONG" : "SHORT"}`;
  } else if ((book.mind?.revengeUntil ?? 0) > now && book.mind?.pairs) {
    const cooled = Object.values(book.mind.pairs).find((p) => p.coolUntil > now);
    if (cooled) doing = `${cooled.symbol.replace(/USDT$/i, "")} · sin revancha`;
  }

  const seeing = voteLead
    ? `${voteLead.name} · ${voteLead.pick === "long" ? "largo" : "corto"} ${
        (voteLead.pick === "long" ? voteLead.long.score : voteLead.short.score).toFixed(1)
      } pts · ${voteLead.pick === "long" ? voteLead.long.yes : voteLead.short.yes} a favor`
    : focus
      ? `${focus.symbol.replace(/USDT$/i, "")} ${ivShort(focus.interval)} · ${
          focus.bias === "buy" ? "compra" : focus.bias === "sell" ? "venta" : "espera"
        } ${focus.confidence.toFixed(0)}% · RSI ${focus.rsi.toFixed(0)}`
      : "Sin lectura aún";

  const name = focus ? focus.symbol.replace(/USDT$/i, "") : "";
  let thinking = "Espero un disparo limpio";
  if (book.positions.length) {
    const p = book.positions[0]!;
    thinking = `No toco ${p.symbol.replace(/USDT$/i, "")}`;
  } else if (focus) {
    const need = neededConfirm(focus.interval, style);
    const c = book.confirms[focus.symbol];
    const n = c && c.fire === focus.bias ? Math.min(c.n, need) : 0;
    if (focus.bias === "buy" && focus.rsi >= 76) thinking = `${name} · RSI alto, no persigo`;
    else if (focus.bias === "sell" && focus.rsi <= 24) thinking = `${name} · RSI bajo, no persigo`;
    else if (focus.bias === "buy" && focus.ichiCloud === "below") thinking = `${name} · nube en contra`;
    else if (focus.bias === "sell" && focus.ichiCloud === "above") thinking = `${name} · nube en contra`;
    else if (Number.isFinite(focus.volRatio) && (focus.volRatio ?? 1) < 0.82) thinking = `${name} · volumen flojo`;
    else if (focus.bias !== "wait" && n < need) thinking = `${name} · velas ${n}/${need}`;
    else if (focus.bias !== "wait" && n >= need) thinking = `${name} · listo si el riesgo da`;
    else thinking = `${name} · ${focus.confidence.toFixed(0)}% vs piso ${minC}%`;
  }

  const newsFacts = (book.mind?.facts ?? []).filter((f) => f.kind === "news").sort((a, b) => b.at - a.at);
  const newsHit = newsFacts[0];
  let news = "Sin titular 24h";
  if (newsHit) {
    const who = newsHit.symbol ? `${newsHit.symbol.replace(/USDT$/i, "")}: ` : "";
    const t = newsHit.text
      .replace(/\s*\([^)]{2,80}\)\s*$/, "")
      .replace(/\s+/g, " ")
      .trim();
    news = `${who}${t}`;
  }

  const work = focus ?? view[0] ?? null;
  let chart = "Sin velas";
  if (work) {
    const coin = work.symbol.replace(/USDT$/i, "");
    const ck = (id: string) => work.checks?.find((c) => c.id === id);
    const acts = [
      `Velas · ${coin}`,
      `Fibonacci · ${coin}`,
      `RSI 14 · ${coin} · ${work.rsi.toFixed(0)}`,
      `MACD · ${coin}`,
    ];
    if (ck("renko")) acts.push(`Renko · ${coin}`);
    if (ck("divergence") && ck("divergence")!.bias !== "wait") acts.push(`Divergencia · ${coin}`);
    if (ck("ichimoku")) acts.push(`Ichimoku · ${coin}`);
    if (ck("supertrend")) acts.push(`Supertrend · ${coin}`);
    if (ck("jerry") && ck("jerry")!.bias !== "wait") acts.push(`Jerry · ${coin}`);
    if (ck("zigzag")) acts.push(`ZigZag · ${coin}`);
    chart = acts[Math.floor(now / 5000) % acts.length]!;
  }

  return { doing, seeing, thinking, news, chart, tf, rows };
}

export function splitPaperTrades(book: PaperBook): { open: PaperTrade[]; closed: PaperTrade[] } {
  const open: PaperTrade[] = [];
  const closed: PaperTrade[] = [];
  for (const t of book.trades) {
    if (t.status === "open") open.push(t);
    else closed.push(t);
  }
  open.sort((a, b) => b.openedAt - a.openedAt);
  closed.sort((a, b) => (b.closedAt ?? b.openedAt) - (a.closedAt ?? a.openedAt));
  return { open, closed };
}

export type PaperReportBucket = {
  key: string;
  n: number;
  wins: number;
  losses: number;
  pnl: number;
};

export type PaperReport = {
  at: number;
  equity: number;
  initial: number;
  cash: number;
  retPct: number;
  peak: number;
  drawdownPct: number;
  openN: number;
  closedN: number;
  wins: number;
  losses: number;
  winRate: number;
  realized: number;
  floating: number;
  grossWin: number;
  grossLoss: number;
  profitFactor: number;
  avgWin: number;
  avgLoss: number;
  expectancy: number;
  avgHoldMs: number;
  exposure: number;
  opsUsed: number;
  maxOps: number;
  dayUsed: number;
  equityHist: number[];
  bySymbol: PaperReportBucket[];
  bySide: { long: PaperReportBucket; short: PaperReportBucket };
  byReason: PaperReportBucket[];
  openRows: Array<{ trade: PaperTrade; mark: number; pnl: number }>;
  closedRows: PaperTrade[];
};

export function paperTradeLivePnl(trade: PaperTrade, mark?: number): number {
  if (trade.status !== "open") return trade.realizedPnl;
  const px = mark ?? trade.entry;
  return trade.qtyLeft * (px - trade.entry) + trade.realizedPnl;
}

export function buildPaperReport(book: PaperBook, marks: Record<string, number>, now = Date.now()): PaperReport {
  const { open, closed } = splitPaperTrades(book);
  const equity = paperEquity(book, marks);
  const openRows = open.map((trade) => {
    const mark = marks[trade.symbol] ?? trade.entry;
    return { trade, mark, pnl: paperTradeLivePnl(trade, mark) };
  });
  const floating = openRows.reduce((s, r) => s + r.pnl, 0);
  const realized = closed.reduce((s, t) => s + t.realizedPnl, 0);
  const winList = closed.filter((t) => t.realizedPnl > 0);
  const lossList = closed.filter((t) => t.realizedPnl < 0);
  const grossWin = winList.reduce((s, t) => s + t.realizedPnl, 0);
  const grossLoss = Math.abs(lossList.reduce((s, t) => s + t.realizedPnl, 0));
  const wins = book.wins || winList.length;
  const losses = book.losses || lossList.length;
  const closedN = closed.length;
  const avgHoldMs =
    closedN > 0
      ? closed.reduce((s, t) => s + Math.max(0, (t.closedAt ?? now) - t.openedAt), 0) / closedN
      : open.length
        ? open.reduce((s, t) => s + Math.max(0, now - t.openedAt), 0) / open.length
        : 0;
  const exposure = open.reduce((s, t) => s + Math.abs(t.qtyLeft) * (marks[t.symbol] ?? t.entry), 0);
  const buckets = new Map<string, PaperReportBucket>();
  const bump = (key: string, pnl: number, closedRow: boolean) => {
    const cur = buckets.get(key) ?? { key, n: 0, wins: 0, losses: 0, pnl: 0 };
    cur.n += 1;
    cur.pnl += pnl;
    if (closedRow && pnl > 0) cur.wins += 1;
    if (closedRow && pnl < 0) cur.losses += 1;
    buckets.set(key, cur);
  };
  for (const t of closed) {
    bump(`sym:${t.symbol}`, t.realizedPnl, true);
    bump(`side:${t.side}`, t.realizedPnl, true);
    bump(`why:${t.exitReason || "otro"}`, t.realizedPnl, true);
  }
  for (const r of openRows) {
    bump(`sym:${r.trade.symbol}`, r.pnl, false);
    bump(`side:${r.trade.side}`, r.pnl, false);
  }
  const bySymbol = [...buckets.values()]
    .filter((b) => b.key.startsWith("sym:"))
    .map((b) => ({ ...b, key: b.key.slice(4).replace(/USDT$/i, "") }))
    .sort((a, b) => Math.abs(b.pnl) - Math.abs(a.pnl));
  const byReason = [...buckets.values()]
    .filter((b) => b.key.startsWith("why:"))
    .map((b) => ({ ...b, key: b.key.slice(4) }))
    .sort((a, b) => b.n - a.n);
  const long = buckets.get("side:long") ?? { key: "long", n: 0, wins: 0, losses: 0, pnl: 0 };
  const short = buckets.get("side:short") ?? { key: "short", n: 0, wins: 0, losses: 0, pnl: 0 };
  const closedPnlN = closedN || 1;
  return {
    at: now,
    equity,
    initial: book.initialUsd,
    cash: book.cashUsd,
    retPct: book.initialUsd > 0 ? ((equity - book.initialUsd) / book.initialUsd) * 100 : 0,
    peak: book.peakUsd,
    drawdownPct: book.peakUsd > 0 ? ((equity - book.peakUsd) / book.peakUsd) * 100 : 0,
    openN: open.length,
    closedN,
    wins,
    losses,
    winRate: wins + losses > 0 ? (wins / (wins + losses)) * 100 : 0,
    realized,
    floating,
    grossWin,
    grossLoss,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? 99 : 0,
    avgWin: winList.length ? grossWin / winList.length : 0,
    avgLoss: lossList.length ? -(grossLoss / lossList.length) : 0,
    expectancy: closedN ? realized / closedPnlN : floating,
    avgHoldMs,
    exposure,
    opsUsed: book.opsUsed,
    maxOps: book.maxOps,
    dayUsed: paperOpsToday(book),
    equityHist: book.equityHist.length ? book.equityHist : [book.initialUsd, equity],
    bySymbol,
    bySide: { long: { ...long, key: "Long" }, short: { ...short, key: "Short" } },
    byReason,
    openRows,
    closedRows: closed,
  };
}

function neededConfirm(interval: string, style: PaperStyle = "intraday"): number {
  const iv = chartInterval(interval);
  if (style === "swing") {
    if (iv === "240" || iv === "D") return 2;
    return 3;
  }
  const b = scalpBand(interval);
  if (b === "ultra") return 4;
  if (b === "fast") return 3;
  if (b === "mid" || b === "hour") return 3;
  return 99;
}

function pushFill(book: PaperBook, fill: Omit<PaperFill, "id">): void {
  book.fills = [{ ...fill, id: `${fill.at}-${Math.random().toString(16).slice(2, 8)}` }, ...book.fills].slice(0, FILLS);
}

function applyOpen(book: PaperBook, qtySigned: number, price: number, lev: PaperLev): number {
  const abs = Math.abs(qtySigned);
  const notional = abs * price;
  const margin = notional / lev;
  const fee = notional * FEE;
  book.cashUsd -= margin + fee;
  return margin;
}

function applyCloseQty(book: PaperBook, pos: PaperPosition, qtySigned: number, price: number): number {
  const abs = Math.abs(qtySigned);
  const posAbs = Math.abs(pos.qty) || abs;
  const frac = Math.min(1, abs / posAbs);
  const marginPart = (pos.marginUsd || abs * pos.entry / clampPaperLev(pos.leverage ?? 1)) * frac;
  const pnl = qtySigned * (price - pos.entry) - abs * (pos.entry + price) * FEE;
  book.cashUsd += marginPart + pnl;
  pos.marginUsd = Math.max(0, (pos.marginUsd || 0) * (1 - frac));
  return pnl;
}

function markHist(book: PaperBook, marks: Record<string, number>): void {
  const eq = paperEquity(book, marks);
  book.equityHist = [...book.equityHist, eq].slice(-HIST);
  if (eq > book.peakUsd) book.peakUsd = eq;
}

function regimeAllows(sig: BtcTradeSignal, side: "long" | "short", btc?: BtcTradeSignal | null): boolean {
  if (!btc || sig.symbol === "BTCUSDT") return true;
  const btcLong = btc.supertrendDir === 1 && btc.price >= btc.ema200;
  const btcShort = btc.supertrendDir === -1 && btc.price <= btc.ema200;
  if (side === "long" && btcShort && btc.bias === "sell") return false;
  if (side === "short" && btcLong && btc.bias === "buy") return false;
  return true;
}

function canEnter(
  sig: BtcTradeSignal,
  side: "long" | "short",
  book: PaperBook,
  voteLed = false,
  btc?: BtcTradeSignal | null,
): boolean {
  void voteLed;
  const now = Date.now();
  const minConf = Math.max(MIN_CONF, paperEntryFloor(book, sig.symbol, now));
  const style = paperStyleOf(book);
  if (!paperAllowsOpen(sig.interval, style)) return false;
  if (!roxyAllowsEntry(book, sig.symbol, sig.confidence, now)) return false;
  if (roxyNewsBlocksSide(book.mind?.facts, sig.symbol, side, now)) return false;
  if (sig.confidence < minConf + roxyNewsConfBump(book.mind?.facts, sig.symbol, side, now)) return false;
  if (sig.bias === "buy" && side === "short") return false;
  if (sig.bias === "sell" && side === "long") return false;
  if (side === "long" && sig.supertrendDir !== 1) return false;
  if (side === "short" && sig.supertrendDir !== -1) return false;
  if (Number.isFinite(sig.ema200) && sig.ema200 > 0) {
    if (side === "long" && sig.price < sig.ema200) return false;
    if (side === "short" && sig.price > sig.ema200) return false;
  }
  if (side === "long" && sig.macdHist <= 0) return false;
  if (side === "short" && sig.macdHist >= 0) return false;
  if (side === "long" && sig.rsi >= 70) return false;
  if (side === "short" && sig.rsi <= 30) return false;
  if (side === "long" && sig.ichiCloud === "below") return false;
  if (side === "short" && sig.ichiCloud === "above") return false;
  if (Number.isFinite(sig.volRatio) && (sig.volRatio ?? 1) < 0.95) return false;
  if (!regimeAllows(sig, side, btc)) return false;
  const plan = entryPlan(sig, side, style);
  const dist = Math.abs(sig.price - plan.stop);
  const minStop = style === "swing" ? 0.007 : 0.005;
  if (!(dist > 0) || dist / sig.price < minStop) return false;
  const reward = Math.abs(plan.t1 - sig.price);
  if (reward / dist < 1.45) return false;
  return true;
}

function sizeQty(book: PaperBook, sig: BtcTradeSignal, side: "long" | "short", marks: Record<string, number>, stopPx = sig.stop): number {
  const lev = paperEffectiveLev(book.mode ?? "all", book.leverage ?? 1);
  const eq = Math.max(1, paperEquity(book, { ...marks, [sig.symbol]: sig.price }));
  const dist = Math.abs(sig.price - stopPx);
  if (!(dist > 0)) return 0;
  const riskUsd = eq * (clampPaperRiskPct(book.riskPct ?? DEFAULT_RISK_PCT) / 100);
  const qtyRisk = riskUsd / dist;
  const qtySize = (eq * (clampPaperSizePct(book.sizePct ?? DEFAULT_SIZE_PCT) / 100) * lev) / sig.price;
  const maxQty = (book.cashUsd * CASH_CAP * lev) / sig.price;
  const qty = Math.min(qtyRisk, qtySize, maxQty);
  const pair = book.mind?.pairs[sig.symbol];
  const now = Date.now();
  const cut = pair && pair.coolUntil > now ? 0.7 : (pair?.stopStreak ?? 0) >= 2 ? 0.75 : (pair?.stopStreak ?? 0) === 1 ? 0.88 : 1;
  const sized = qty * cut;
  if (!(sized > 0) || sized * sig.price < 25) return 0;
  return side === "long" ? sized : -sized;
}

export function resetPaperBook(
  initialUsd: number,
  universe: PaperUniverse = "ALL",
  maxOps = DEFAULT_MAX_OPS,
  mode: PaperMode = "all",
  leverage: PaperLev = 1,
): PaperBook {
  return emptyPaperBook(initialUsd, universe, maxOps, mode, leverage);
}

function shouldTick(book: PaperBook, symbol: string): boolean {
  if (book.universe === "ALL") return true;
  if (book.universe === symbol) return true;
  return book.positions.some((p) => p.symbol === symbol);
}

function findTrade(book: PaperBook, id: string): PaperTrade | undefined {
  return book.trades.find((t) => t.id === id);
}

function closeTrade(book: PaperBook, pos: PaperPosition, at: number, price: number, reason: string, pnl: number): void {
  const t = findTrade(book, pos.id);
  if (!t) {
    const created = tradeFromPosition(pos);
    created.status = "closed";
    created.qtyLeft = 0;
    created.closedAt = at;
    created.exit = price;
    created.exitReason = reason;
    created.realizedPnl = pnl;
    book.trades = [created, ...book.trades].slice(0, TRADES);
    return;
  }
  t.qtyLeft = 0;
  t.stop = pos.stop;
  t.t1Done = pos.t1Done;
  t.closedAt = at;
  t.exit = price;
  t.exitReason = reason;
  t.realizedPnl += pnl;
  t.status = "closed";
}

export function tickPaper(
  book: PaperBook,
  sig: BtcTradeSignal,
  opts?: { skipHist?: boolean; marks?: Record<string, number>; openKey?: string | null; btc?: BtcTradeSignal | null },
): { book: PaperBook; events: PaperEvent[] } {
  const events: PaperEvent[] = [];
  if (!shouldTick(book, sig.symbol)) return { book, events };

  const next: PaperBook = {
    ...book,
    fills: [...book.fills],
    equityHist: [...book.equityHist],
    positions: book.positions.map((p) => ({ ...p })),
    trades: book.trades.map((t) => ({ ...t })),
    confirms: { ...book.confirms },
  };
  const px = sig.price;
  const now = Date.now();
  const voted = parseRoxyOpenKey(opts?.openKey);
  const voteHit = Boolean(voted && voted.symbol === sig.symbol);
  const fire = voteHit
    ? voted!.side === "long"
      ? "buy"
      : "sell"
    : sig.bias === "buy" || sig.bias === "sell"
      ? sig.bias
      : "wait";
  const prev = next.confirms[sig.symbol] ?? { fire: "wait" as const, n: 0 };
  const n = fire === prev.fire && fire !== "wait" ? prev.n + 1 : fire === "wait" ? 0 : 1;
  next.confirms[sig.symbol] = { fire, n };

  const pos = next.positions.find((p) => p.symbol === sig.symbol);
  if (pos) {
    const long = pos.qty > 0;
    const hitStop = long ? px <= pos.stop : px >= pos.stop;
    const hitT2 = long ? px >= pos.t2 : px <= pos.t2;
    const hitT1 = !pos.t1Done && (long ? px >= pos.t1 : px <= pos.t1);
    const need = neededConfirm(sig.interval, paperStyleOf(next));
    const flip = (long && fire === "sell" && n >= need) || (!long && fire === "buy" && n >= need);

    const dropPos = () => {
      next.positions = next.positions.filter((p) => p.symbol !== sig.symbol);
    };

    if (hitStop) {
      const pnl = applyCloseQty(next, pos, pos.qty, px);
      pushFill(next, {
        at: now,
        symbol: sig.symbol,
        side: pos.side,
        action: "close",
        reason: "stop",
        price: px,
        qty: pos.qty,
        pnl,
        note: `${sig.symbol} stop`,
      });
      events.push({ kind: "close", side: pos.side, symbol: sig.symbol, reason: "stop", price: px, pnl, note: `${sig.symbol} stop` });
      if (pnl >= 0) next.wins += 1;
      else next.losses += 1;
      closeTrade(next, pos, now, px, "stop", pnl);
      dropPos();
      next.confirms[sig.symbol] = { fire: "wait", n: 0 };
    } else if (hitT2) {
      const pnl = applyCloseQty(next, pos, pos.qty, px);
      pushFill(next, {
        at: now,
        symbol: sig.symbol,
        side: pos.side,
        action: "close",
        reason: "t2",
        price: px,
        qty: pos.qty,
        pnl,
        note: `${sig.symbol} T2`,
      });
      events.push({ kind: "close", side: pos.side, symbol: sig.symbol, reason: "t2", price: px, pnl, note: `${sig.symbol} T2` });
      if (pnl >= 0) next.wins += 1;
      else next.losses += 1;
      closeTrade(next, pos, now, px, "t2", pnl);
      dropPos();
    } else if (hitT1) {
      const t1Frac = clampPaperT1Pct(next.t1Pct ?? DEFAULT_T1_PCT) / 100;
      const part = pos.qty * t1Frac;
      const pnl = applyCloseQty(next, pos, part, px);
      pos.qty -= part;
      pos.t1Done = true;
      pos.stop = pos.entry;
      const t = findTrade(next, pos.id) ?? tradeFromPosition(pos);
      if (!findTrade(next, pos.id)) next.trades = [t, ...next.trades];
      t.qtyLeft = pos.qty;
      t.t1Done = true;
      t.t1At = now;
      t.t1Price = px;
      t.t1Pnl = pnl;
      t.realizedPnl += pnl;
      t.stop = pos.stop;
      pushFill(next, {
        at: now,
        symbol: sig.symbol,
        side: pos.side,
        action: "scale",
        reason: "t1",
        price: px,
        qty: part,
        pnl,
        note: `${sig.symbol} T1`,
      });
      events.push({ kind: "scale", side: pos.side, symbol: sig.symbol, reason: "t1", price: px, pnl, note: `${sig.symbol} T1` });
      if (pnl >= 0) next.wins += 1;
    } else if (flip) {
      const uPnl = pos.qty * (px - pos.entry);
      if (!(uPnl < 0 && !pos.t1Done)) {
        const pnl = applyCloseQty(next, pos, pos.qty, px);
        pushFill(next, {
          at: now,
          symbol: sig.symbol,
          side: pos.side,
          action: "close",
          reason: "flip",
          price: px,
          qty: pos.qty,
          pnl,
          note: `${sig.symbol} sesgo`,
        });
        events.push({ kind: "close", side: pos.side, symbol: sig.symbol, reason: "flip", price: px, pnl, note: `${sig.symbol} sesgo` });
        if (pnl >= 0) next.wins += 1;
        else next.losses += 1;
        closeTrade(next, pos, now, px, "flip", pnl);
        dropPos();
      }
    } else if (
      paperStyleOf(next) !== "swing" &&
      now - pos.openedAt >= scalpMaxHoldMs(pos.interval || sig.interval) &&
      pos.qty * (px - pos.entry) >= 0
    ) {
      const pnl = applyCloseQty(next, pos, pos.qty, px);
      pushFill(next, {
        at: now,
        symbol: sig.symbol,
        side: pos.side,
        action: "close",
        reason: "time",
        price: px,
        qty: pos.qty,
        pnl,
        note: `${sig.symbol} tiempo scalp`,
      });
      events.push({ kind: "close", side: pos.side, symbol: sig.symbol, reason: "time", price: px, pnl, note: `${sig.symbol} tiempo` });
      if (pnl >= 0) next.wins += 1;
      else next.losses += 1;
      closeTrade(next, pos, now, px, "time", pnl);
      dropPos();
    } else if (
      paperStyleOf(next) !== "swing" &&
      uruguayDayKey(pos.openedAt) !== uruguayDayKey(now) &&
      pos.qty * (px - pos.entry) >= 0
    ) {
      const pnl = applyCloseQty(next, pos, pos.qty, px);
      pushFill(next, {
        at: now,
        symbol: sig.symbol,
        side: pos.side,
        action: "close",
        reason: "day",
        price: px,
        qty: pos.qty,
        pnl,
        note: `${sig.symbol} cierre de día`,
      });
      events.push({ kind: "close", side: pos.side, symbol: sig.symbol, reason: "day", price: px, pnl, note: `${sig.symbol} día` });
      if (pnl >= 0) next.wins += 1;
      else next.losses += 1;
      closeTrade(next, pos, now, px, "day", pnl);
      dropPos();
    } else if (pos.t1Done && long && Number.isFinite(sig.supertrend) && sig.supertrendDir === 1 && sig.supertrend > pos.stop && sig.supertrend < px) {
      pos.stop = Math.max(pos.stop, sig.supertrend);
      const t = findTrade(next, pos.id);
      if (t) t.stop = pos.stop;
    } else if (pos.t1Done && !long && Number.isFinite(sig.supertrend) && sig.supertrendDir === -1 && sig.supertrend < pos.stop && sig.supertrend > px) {
      pos.stop = Math.min(pos.stop, sig.supertrend);
      const t = findTrade(next, pos.id);
      if (t) t.stop = pos.stop;
    }
  }

  const hasPos = next.positions.some((p) => p.symbol === sig.symbol);
  const underCap = paperCanOpen(next, now);
  const mode = normalizePaperMode(next.mode);
  const lev = paperEffectiveLev(mode, next.leverage ?? 1);
  const need = neededConfirm(sig.interval, paperStyleOf(next));
  if (next.armed && underCap && !hasPos && (fire === "buy" || fire === "sell") && n >= need) {
    const side = fire === "buy" ? "long" : "short";
    const voteOk = !opts?.openKey || opts.openKey === `${sig.symbol}:${side}`;
    if (voteOk && paperAllowsSide(mode, side) && paperAllowsOpen(sig.interval, paperStyleOf(next)) && canEnter(sig, side, next, voteHit, opts?.btc)) {
      const marks = { ...(opts?.marks ?? {}), [sig.symbol]: px };
      const plan = entryPlan(sig, side, paperStyleOf(next));
      const qty = sizeQty(next, sig, side, marks, plan.stop);
      if (qty !== 0) {
        const marginUsd = applyOpen(next, qty, px, lev);
        const id = `${now}-${sig.symbol}`;
        const opened: PaperPosition = {
          id,
          side,
          symbol: sig.symbol,
          interval: sig.interval,
          qty,
          entry: px,
          stop: plan.stop,
          t1: plan.t1,
          t2: plan.t2,
          t1Done: false,
          openedAt: now,
          leverage: lev,
          venue: paperVenueOf(mode),
          marginUsd,
        };
        next.positions.push(opened);
        next.opsUsed += 1;
        next.trades = [tradeFromPosition(opened), ...next.trades].slice(0, TRADES);
        pushFill(next, {
          at: now,
          symbol: sig.symbol,
          side,
          action: "open",
          reason: "signal",
          price: px,
          qty,
          note: `${sig.symbol} ${sig.confidence}%`.slice(0, 120),
        });
        events.push({
          kind: "open",
          side,
          symbol: sig.symbol,
          reason: "signal",
          price: px,
          note: `${side === "long" ? "LONG" : "SHORT"} ${sig.symbol}`,
        });
      }
    }
  }

  if (events.length) {
    if (!next.mind) next.mind = emptyRoxyMind();
    applyRoxyLearn(next, events, now);
  }
  if (!opts?.skipHist) markHist(next, { ...(opts?.marks ?? {}), [sig.symbol]: px });
  return { book: next, events };
}

export function tickPaperMany(book: PaperBook, signals: BtcTradeSignal[]): { book: PaperBook; events: PaperEvent[] } {
  const marks: Record<string, number> = {};
  for (const s of signals) marks[s.symbol] = s.price;
  const ballots = rankRoxyBallots(signals, book.mind?.facts, {
    long: paperAllowsSide(normalizePaperMode(book.mode), "long"),
    short: paperAllowsSide(normalizePaperMode(book.mode), "short"),
  });
  const openKey = roxyBallotOpenKey(ballots);
  const btc = signals.find((s) => s.symbol === "BTCUSDT") ?? null;
  let cur = book;
  const events: PaperEvent[] = [];
  for (const sig of signals) {
    const r = tickPaper(cur, sig, { skipHist: true, marks, openKey, btc });
    cur = r.book;
    events.push(...r.events);
  }
  markHist(cur, marks);
  if (!cur.mind) cur.mind = emptyRoxyMind();
  cur.mind.facts = ingestTapeFacts(cur.mind.facts ?? [], signals, Date.now());
  return { book: cur, events };
}

function ivTalk(iv: string): string {
  const m: Record<string, string> = {
    "1s": "1 segundo",
    LIVE: "tiempo real",
    "1": "1 minuto",
    "1m": "1 minuto",
    "5": "5 minutos",
    "5m": "5 minutos",
    "15": "15 minutos",
    "15m": "15 minutos",
    "30": "30 minutos",
    "30m": "30 minutos",
    "60": "1 hora",
    "1h": "1 hora",
    "240": "4 horas",
    "4h": "4 horas",
    D: "1 día",
    "1d": "1 día",
  };
  return m[iv] ?? (iv || "este gráfico");
}

function usdTalk(n: number): string {
  if (!Number.isFinite(n)) return "—";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(n);
}

function pxTalk(n: number): string {
  if (!Number.isFinite(n)) return "—";
  if (n >= 1000) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (n >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 4 });
  return n.toLocaleString("en-US", { minimumFractionDigits: 4, maximumFractionDigits: 6 });
}

function holdBrief(
  pos: PaperPosition,
  px: number,
  sig: BtcTradeSignal | undefined,
  t1Pct: number,
): { title: string; status: string; think: string } {
  const name = pos.symbol.replace(/USDT$/i, "");
  const short = pos.side === "short";
  const u = pos.qty * (px - pos.entry);
  const uTxt = `${u >= 0 ? "+" : ""}${usdTalk(u)}`;
  const nearStop = pos.entry > 0 && Math.abs(px - pos.stop) / pos.entry <= 0.004;
  const nearT1 = !pos.t1Done && pos.entry > 0 && Math.abs(px - pos.t1) / pos.entry <= 0.004;
  const green = u >= 0;
  const status = `${name} ${short ? "Short" : "Long"}: entrada ${pxTalk(pos.entry)}, ahora ${pxTalk(px)} (${uTxt}). Stop ${pxTalk(pos.stop)} · T1 ${pxTalk(pos.t1)} · T2 ${pxTalk(pos.t2)}.`;
  let think = "";
  if (nearStop) {
    think = short
      ? `Está rozando el stop. Si sigue subiendo salgo en ${pxTalk(pos.stop)}; si rechaza, todavía puede ir a T1 ${pxTalk(pos.t1)}. No promedio.`
      : `Está rozando el stop ${pxTalk(pos.stop)}. Si pincha, cierro. Si aguanta, el plan sigue a T1 ${pxTalk(pos.t1)}.`;
  } else if (nearT1) {
    think = `Está a un paso de T1 ${pxTalk(pos.t1)}. Si lo toca cobro el ${t1Pct}% y dejo el resto con stop en la entrada. Si se da vuelta antes, el stop manda.`;
  } else if (pos.t1Done) {
    think = `Ya cobré parcial. El resto vive de prestado: T2 ${pxTalk(pos.t2)} o stop en ${pxTalk(pos.stop)}.`;
  } else if (green) {
    think = short
      ? `El short me está pagando. Si sigue bajando veo T1 ${pxTalk(pos.t1)}; si rebota fuerte, el stop ${pxTalk(pos.stop)} me saca. No lo cierro a mano.`
      : `El long va a favor. Camino a T1 ${pxTalk(pos.t1)}. Un rechazo me deja en el stop ${pxTalk(pos.stop)}.`;
  } else {
    think = short
      ? `El short está un poco en contra. Puede ser ruido y después bajar a T1 ${pxTalk(pos.t1)}, o irse al stop ${pxTalk(pos.stop)}. Yo no toco: el mapa decide.`
      : `El long está flojo. Puede recuperar hacia T1 ${pxTalk(pos.t1)} o irse al stop ${pxTalk(pos.stop)}. Sigo el plan, no improviso.`;
  }
  if (sig) {
    if (short && sig.bias === "buy" && sig.confidence >= 58) {
      think += ` El tape ahora tira alcista (${sig.confidence.toFixed(0)}%): alerta, no salida anticipada.`;
    } else if (!short && sig.bias === "sell" && sig.confidence >= 58) {
      think += ` El tape se puso vendedor: vigilo el stop, no agrando.`;
    } else if (short && sig.bias === "sell") {
      think += ` El sesgo sigue vendedor: favorece que busque T1.`;
    } else if (!short && sig.bias === "buy") {
      think += ` El sesgo sigue comprador: favorece el camino a T1.`;
    }
  }
  return { title: green ? `Cómo va ${name}` : `${name} en contra`, status, think };
}

function voiceHash(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

type RoxyMood = "real" | "dry" | "fun";

function moodOf(seed: string): RoxyMood {
  const r = voiceHash(seed + "|mood") % 10;
  if (r === 0) return "fun";
  if (r <= 2) return "dry";
  return "real";
}

function normTalk(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9% ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tooClose(a: string, b: string): boolean {
  return roxyTooClose(a, b);
}

function speak(
  seed: string,
  pack: { real: string[]; dry?: string[]; fun?: string[] },
  avoid?: string | string[],
): string {
  const corpus = (Array.isArray(avoid) ? avoid : avoid ? [avoid] : []).map(normTalk).filter(Boolean);
  const trySeed = (s: string) => {
    const mood = moodOf(s);
    const bank = mood === "fun" && pack.fun?.length ? pack.fun : mood === "dry" && pack.dry?.length ? pack.dry : pack.real;
    return bank[voiceHash(s + mood) % bank.length]!;
  };
  let s = seed;
  for (let i = 0; i < 28; i++) {
    const t = trySeed(s);
    if (!corpus.some((c) => tooClose(t, c))) return t;
    s = `${seed}~${i}`;
  }
  const all = [...pack.real, ...(pack.dry ?? []), ...(pack.fun ?? [])];
  const leftover = all.filter((t) => !corpus.some((c) => tooClose(t, c)));
  if (leftover.length) return leftover[voiceHash(seed + "fresh") % leftover.length]!;
  return "";
}

function cloudTalk(seed: string, c: BtcTradeSignal["ichiCloud"], avoid: string[]): string {
  if (c === "above") {
    return speak(seed + "c", {
      real: ["el precio está arriba de la nube, y eso me gusta, no me alcanza sola", "la nube le está haciendo de piso, por ahora"],
      dry: ["arriba de la nube, sí. Tranquila, no es un milagro", "la nube sostiene. Yo todavía no festejo"],
      fun: ["la nube nos da un colchón. Cómoda, nada más"],
    }, avoid);
  }
  if (c === "below") {
    return speak(seed + "c", {
      real: ["estamos debajo de la nube, el sesgo viene pesado", "con la nube arriba, me cuesta comprar"],
      dry: ["debajo de la nube el techo queda feo", "si alguien grita rebote mágico, yo paso"],
      fun: ["la nube nos dejó en visto. Clásico"],
    }, avoid);
  }
  if (c === "inside") {
    return speak(seed + "c", {
      real: ["estamos dentro de la nube, zona de duda", "nube adentro, espero que elija un lado"],
      dry: ["metidos en la niebla. Acá todo el mundo se vuelve experto", "la nube nos tragó, no firmo nada en la bruma"],
      fun: ["nube adentro, como cuando no se entiende ni el clima"],
    }, avoid);
  }
  return "";
}

function rsiTalk(seed: string, rsi: number, avoid: string[]): string {
  const n = rsi.toFixed(0);
  if (rsi >= 76) {
    return speak(seed + "r", {
      real: [`El erre ese i está en ${n}, estiradísimo. Perseguir acá es pagar el nervio`],
      dry: [`Erre ese i en ${n}. Comprar ahora es invitar al que vende`],
      fun: [`Erre ese i ${n}. Si esto fuera fiesta, ya estarían sacando las sillas`],
    }, avoid);
  }
  if (rsi >= 68) {
    return speak(seed + "r", {
      real: [`El erre ese i está en ${n}. Hay fuerza, y también gente llegando tarde`],
      dry: [`Erre ese i ${n}, lindo momentum, saturación a la vuelta`],
      fun: [`Erre ese i ${n}. El globo está lindo, yo no le pongo más aire`],
    }, avoid);
  }
  if (rsi <= 24) {
    return speak(seed + "r", {
      real: [`El erre ese i está en ${n}, sobreventa extrema. No vendo el piso`],
      dry: [`Erre ese i ${n}. Vender más es patear a un caído`],
      fun: [`Erre ese i ${n}. El piso hace teatro, yo no aplaudo todavía`],
    }, avoid);
  }
  if (rsi <= 32) {
    return speak(seed + "r", {
      real: [`El erre ese i está en ${n}, hay mal humor vendedor, lo respeto`],
      dry: [`Erre ese i ${n}, el mercado está de malas`],
      fun: [`Erre ese i ${n}. Bajón con estilo, yo no me sumo al coro`],
    }, avoid);
  }
  return speak(seed + "r", {
    real: [`El erre ese i está en ${n}, zona tranquila, sirve para pensar`],
    dry: [`Erre ese i ${n}, equilibrado y un poco aburrido. Mejor así`],
    fun: [`Erre ese i ${n}. Ni euforia ni funeral`],
  }, avoid);
}

function oneDetail(seed: string, s: BtcTradeSignal, avoid: string[], angle: number): string {
  const slot = angle % 4;
  if (slot === 0) return rsiTalk(seed, s.rsi, avoid);
  if (slot === 1) return cloudTalk(seed, s.ichiCloud, avoid);
  if (slot === 2) {
    return speak(seed + "st", {
      real: [s.supertrendDir === 1 ? "el supertrend sigue para arriba" : "el supertrend sigue para abajo"],
      dry: [s.supertrendDir === 1 ? "el supertrend no se bajó" : "el supertrend sigue con los vendedores"],
      fun: [s.supertrendDir === 1 ? "el supertrend está de buen humor" : "el supertrend se puso serio"],
    }, avoid);
  }
  const hist = s.macdHist;
  return speak(seed + "md", {
    real: [hist >= 0 ? "el mac d acompaña para arriba" : "el mac d no firma el alza"],
    dry: [hist >= 0 ? "el mac d en verde, sin fanfarria" : "el mac d flojo, yo tampoco me emociono"],
    fun: [hist >= 0 ? "el mac d asiente, como quien dice bueno, sigo" : "el mac d cruzó los brazos"],
  }, avoid);
}

function reasonTalk(reason: string): string {
  if (reason === "stop") return "el stop";
  if (reason === "t2") return "el objetivo 2";
  if (reason === "t1") return "el objetivo 1";
  if (reason === "flip") return "un giro de sesgo";
  if (reason === "time") return "tiempo de scalp";
  if (reason === "day") return "cierre del día";
  if (reason === "swing") return "cierre de swing";
  return reason;
}

export function pushPaperNote(book: PaperBook, note: Omit<PaperNote, "id">): PaperBook {
  if (!note.body.trim()) return book;
  const last = book.notes[0];
  if (last && roxyTooClose(last.body, note.body)) {
    return book;
  }
  if (book.notes.some((n) => roxyTooClose(n.body, note.body))) {
    return book;
  }
  const same = last && last.fingerprint === note.fingerprint;
  const fresh = last && note.at - last.at < 75_000;
  if (same && fresh) {
    return book;
  }
  const full: PaperNote = {
    ...note,
    id: `${note.at}-${Math.random().toString(16).slice(2, 8)}`,
  };
  const mind = book.mind ?? emptyRoxyMind();
  mind.said = rememberRoxySaid(mind.said ?? [], [note.title, ...note.body.split(/\n+/)]);
  if (/caf[eé]/i.test(`${note.title} ${note.body}`)) mind.coffee = (mind.coffee ?? 0) + 1;
  return { ...book, mind, notes: [full, ...(book.notes ?? [])].slice(0, NOTES) };
}

function newsClip(
  book: PaperBook,
  tag: (symbol: string) => string,
  wantSyms: string[],
  recent: string[],
  seed: string,
): string {
  const fact = pickFreshFact(book.mind?.facts ?? [], "news", wantSyms, recent, voiceHash(seed + "news"));
  if (!fact) return "";
  let t = fact.text.replace(/\s*\([^)]*\)\s*$/, "").trim();
  if (t.length > 150) t = `${t.slice(0, 147)}…`;
  const who = fact.symbol ? tag(fact.symbol) : "cripto";
  return speak(
    seed + "nws",
    {
      real: [
        `Noticia del momento en ${who}: ${t}.`,
        `Acabo de leer en el desk: ${t}.`,
        `En el wire ahora, ${who}: ${t}.`,
      ],
      dry: [`Titular fresco de ${who}: ${t}.`],
      fun: [`Mientras, en noticias: ${t}.`],
    },
    recent,
  );
}

function biasWord(bias: string): string {
  if (bias === "buy") return "compra";
  if (bias === "sell") return "venta";
  return "sin lado claro";
}

export function narratePaper(
  book: PaperBook,
  signals: BtcTradeSignal[],
  events: PaperEvent[],
  tag: (symbol: string) => string,
): Omit<PaperNote, "id"> {
  const at = Date.now();
  const hush = (sceneKey: string): Omit<PaperNote, "id"> => ({
    at,
    tone: "idle",
    title: "Silencio",
    body: "",
    fingerprint: `hush/${sceneKey}`,
  });
  const focused =
    book.universe === "ALL"
      ? signals
      : signals.filter((s) => s.symbol === book.universe || book.positions.some((p) => p.symbol === s.symbol));
  const view = focused.length ? focused : signals;
  const lead = [...view].sort((a, b) => b.confidence - a.confidence)[0];
  const marks: Record<string, number> = {};
  for (const s of view) marks[s.symbol] = s.price;
  const holding = book.positions.length > 0;
  const sceneKey = roxySceneKey({
    armed: book.armed,
    universe: book.universe,
    opsUsed: book.opsUsed,
    maxOps: book.maxOps,
    positions: book.positions,
    lead,
    interval: lead?.interval || book.runInterval,
    heat: holding ? roxyPosHeat(book.positions, marks) : "",
  });
  if (
    !roxyMaySpeak({
      quietUntil: book.mind?.quietUntil,
      lastTalkKey: book.mind?.lastTalkKey,
      lastNoteAt: book.notes[0]?.at,
      sceneKey,
      hasEvents: events.length > 0,
      now: at,
      holding,
    })
  ) {
    if (book.mind) book.mind.lastTalkKey = sceneKey;
    return hush(sceneKey);
  }

  const beat = Math.floor(at / 18_000);
  const left = paperOpsLeft(book);
  const atCap = paperAtOpsCap(book);
  const minC = paperMinConfOf(book);
  const risk = clampPaperRiskPct(book.riskPct ?? 1);
  const t1p = clampPaperT1Pct(book.t1Pct ?? 50);
  const buys = [...view.filter((s) => s.bias === "buy")].sort((a, b) => b.confidence - a.confidence);
  const sells = [...view.filter((s) => s.bias === "sell")].sort((a, b) => b.confidence - a.confidence);
  const hot = buys[0] ?? sells[0] ?? lead;
  const rawIv = view[0]?.interval || book.runInterval || "";
  const iv = ivTalk(rawIv);
  const band = scalpBand(rawIv);
  const tradeStyle = paperStyleOf(book);
  const recent = [
    ...(book.mind?.said ?? []),
    ...(book.notes ?? []).slice(0, 12).flatMap((n) => [n.title, ...(n.body.split(/\n+/))]),
  ];
  const angle = beat % 5;
  const seed = `${beat}|a${angle}|s${book.mind?.said?.length ?? 0}|n${book.mind?.facts?.length ?? 0}|${book.universe}|${rawIv}|${lead?.symbol ?? ""}|${lead?.bias ?? "x"}|${Math.round((lead?.confidence ?? 0) / 4)}|${book.armed ? 1 : 0}|${book.positions.length}`;
  const paras: string[] = [];
  const wantSyms = book.universe === "ALL" ? view.map((s) => s.symbol) : [book.universe];
  const nws = () => newsClip(book, tag, wantSyms, recent, seed);

  for (const ev of events) {
    const name = tag(ev.symbol);
    if (ev.kind === "open") {
      paras.push(
        speak(
          seed + ev.symbol + "o",
          {
            real: [
              `Abrí ${name} ${ev.side === "long" ? "larga" : "corta"} a ${usdTalk(ev.price)} en ${iv}. Riesgo ${risk}%. Ahora dejo correr stop y objetivos.`,
              `Entré en ${name} a ${usdTalk(ev.price)}. ${tradeStyle === "swing" ? "Swing: salgo por stop, objetivo o giro." : "Scalp del día: si no paga, salgo."}`,
            ],
            dry: [`Operación nueva: ${name} a ${usdTalk(ev.price)}. Ya está en el libro.`],
            fun: [`Listo, ${name} es mía a ${usdTalk(ev.price)}. Ahora a no manosearla.`],
          },
          recent,
        ),
      );
    } else if (ev.kind === "scale") {
      paras.push(
        speak(
          seed + ev.symbol + "sc",
          {
            real: [`Saqué el ${t1p}% de ${name} en el primer objetivo y subí el stop a la entrada.`],
            dry: [`Parcial en ${name}. El resto ya no me puede devolver el mismo riesgo.`],
            fun: [`${name} me pagó un adelanto. El resto, que se luzca.`],
          },
          recent,
        ),
      );
    } else {
      const pnl = ev.pnl ?? 0;
      const signed = `${pnl >= 0 ? "+" : ""}${usdTalk(pnl)}`;
      paras.push(
        speak(
          seed + ev.symbol + "cl",
          {
            real: [`Cerré ${name} por ${reasonTalk(ev.reason)}: ${signed}. No persigo el mismo movimiento.`],
            dry: [`Salí de ${name} (${signed}). Capítulo cerrado.`],
            fun: [`Listo ${name}, ${signed}. Sin bis.`],
          },
          recent,
        ),
      );
    }
  }

  let tone: PaperNoteTone = "idle";
  let title = speak(seed + "t0", { real: ["Resumen", "Lo que estoy haciendo", "Ahora"], dry: ["Tape"], fun: ["De turno"] }, recent);

  if (!book.armed) {
    tone = "pause";
    title = "En pausa";
    paras.push(
      speak(seed + "off", {
        real: ["Estoy en pausa: miro el tape y las noticias, no abro nada nuevo."],
        dry: ["OFF. Solo lectura."],
        fun: ["Pausa. Opino, no disparo."],
      }, recent),
    );
  } else if (atCap && !book.positions.length) {
    tone = "cap";
    title = "Tope del día";
    paras.push(
      speak(seed + "cap0", {
        real: [`Ya usé las ${book.maxOps} operaciones. Sigo el mercado, no entro otra.`],
        dry: ["Cupo lleno. Solo comento."],
      }, recent),
    );
  } else if (atCap) {
    tone = "cap";
    title = "Solo gestiono";
    paras.push(
      speak(seed + "cap1", {
        real: ["El cupo está lleno. Cuido lo abierto: stop y objetivos, nada de una más."],
      }, recent),
    );
  } else if (events.some((e) => e.kind === "open")) {
    tone = "open";
    title = "Entré";
  } else if (events.some((e) => e.kind === "scale")) {
    tone = "adjust";
    title = "Parcial cobrado";
  } else if (events.some((e) => e.kind === "close")) {
    tone = "close";
    title = "Cerré";
    if (left > 0) {
      paras.push(
        speak(seed + "pc", {
          real: [`Me quedan ${left} en el día. La próxima idea tiene que ser otra, no la misma.`],
        }, recent),
      );
    }
  } else if (book.positions.length) {
    tone = "hold";
    const t1pHold = clampPaperT1Pct(book.t1Pct ?? 50);
    const briefs = book.positions.map((pos) => {
      const s = view.find((x) => x.symbol === pos.symbol);
      return holdBrief(pos, s?.price ?? pos.entry, s, t1pHold);
    });
    title = briefs[0]?.title ?? "Operación abierta";
    for (const b of briefs) {
      paras.push(`${b.status} ${b.think}`);
    }
  } else if (tradeStyle === "swing" && !paperAllowsOpen(rawIv, "swing")) {
    tone = "idle";
    title = "Otro gráfico";
    paras.push(
      speak(seed + "sw", {
        real: [`Estoy en swing. En ${iv} solo miro contexto; para abrir quiero 15 minutos, 1 hora, 4 horas o diario.`],
      }, recent),
    );
  } else if (tradeStyle !== "swing" && band === "context") {
    tone = "idle";
    title = "Mapa, no clic";
    const name = hot ? tag(hot.symbol) : "el tape";
    paras.push(
      speak(seed + "ctx", {
        real: [
          `Estoy en ${iv}, esto me sirve de mapa. ${hot ? `${name} va de ${biasWord(hot.bias)} al ${hot.confidence.toFixed(0)}%.` : ""} Para operar intradía bajo a velas más cortas.`,
        ],
      }, recent),
    );
  } else if (!view.length) {
    paras.push(
      speak(seed + "empty", {
        real: ["Todavía no me llega una lectura. Cuando haya confluencia, armo el resumen."],
      }, recent),
    );
  } else if (hot && (hot.bias === "buy" || hot.bias === "sell") && hot.confidence >= minC) {
    tone = "watch";
    const name = tag(hot.symbol);
    const goingBuy = hot.bias === "buy";
    title = goingBuy ? `Miro compra en ${name}` : `Miro venta en ${name}`;
    const conf = book.confirms[hot.symbol];
    const need = neededConfirm(hot.interval, tradeStyle);
    const count = conf && conf.fire === hot.bias ? Math.min(conf.n, need) : 0;
    paras.push(
      speak(seed + "watch", {
        real: [
          `Resumen: ${name} tira a ${biasWord(hot.bias)} al ${hot.confidence.toFixed(0)}% en ${iv}. ${oneDetail(seed, hot, recent, angle)}. ${count >= need ? "Si el riesgo da, el próximo paso es entrar." : `Voy ${count} de ${need} velas de confirmación; si se desarma, cancelo.`}`,
          `Lo que estoy haciendo: esperar ${name}. Hay olor a ${biasWord(hot.bias)}, alineación ${hot.confidence.toFixed(0)}%. ${oneDetail(seed + "d", hot, recent, angle + 1)}. No corro el primer guiño.`,
        ],
        dry: [`${name}: ${biasWord(hot.bias)}, ${hot.confidence.toFixed(0)}%. ${count}/${need} confirmaciones.`],
        fun: [`${name} me guiña (${hot.confidence.toFixed(0)}%). Yo pido que se quede dos velas. ${oneDetail(seed + "f", hot, recent, angle)}.`],
      }, recent),
    );
  } else if (hot) {
    tone = "idle";
    const name = tag(hot.symbol);
    title = speak(seed + "ti", { real: ["Sin disparo", "Espero algo limpio"], dry: ["Nada maduro"], fun: ["Manos quietas"] }, recent);
    const board =
      buys.length || sells.length
        ? `Lo más vivo es ${name} (${biasWord(hot.bias)}, ${hot.confidence.toFixed(0)}%), pero no me alcanza el piso de ${minC}%.`
        : `En ${iv} nadie me da un comprar o vender limpio.`;
    paras.push(
      speak(seed + "idle", {
        real: [
          `${board} ${lead ? oneDetail(seed, lead, recent, angle) + "." : ""} Yo espero. Me quedan ${left} operaciones en el día.`,
          `Ahora mismo no hay oficio. ${board}`,
        ],
        dry: [`Sin orden. ${board}`],
        fun: [`Nada que merezca clic. ${board}`],
      }, recent),
    );
  }

  const news = nws();
  if (news && (events.length || tone === "watch" || tone === "open" || tone === "close" || tone === "adjust" || tone === "hold")) {
    paras.push(news);
  }

  const last = book.notes[0];
  const body = paras.filter(Boolean).slice(0, 4).join(" ");
  if (last && !events.length && body && roxyTooClose(body, last.body)) {
    return { at: last.at, tone: last.tone, title: last.title, body: last.body, fingerprint: last.fingerprint };
  }
  const fingerprint = [
    tone,
    String(beat),
    `a${angle}`,
    book.armed ? "on" : "off",
    book.universe,
    String(book.maxOps),
    String(book.opsUsed),
    book.positions.map((p) => `${p.id}:${p.t1Done ? "t1" : "open"}`).join(","),
    view.map((s) => `${s.symbol}:${s.bias}:${Math.round(s.confidence / 5) * 5}`).join("|"),
    events.map((e) => e.kind + e.symbol).join(","),
    moodOf(seed),
    String(book.mind?.newsAt ?? 0),
    String(book.mind?.said?.length ?? 0),
  ].join("/");

  if (book.mind) markRoxySpoke(book.mind, sceneKey, events, at, holding);
  return { at, tone, title, body, fingerprint };
}
