import { db } from "../db.js";
import { fetchMonitorBtcUsd, fetchNiceHashExternalRigs2Only } from "./nicehashExternalRigsMerge.js";
import { nhAcceptedSpeedLooksLikeTh, nhPickPrimaryMiningStat, nhRigSpeedAcceptedFromStats } from "./nhSpeedAccepted.js";
import {
  artDayKey,
  artMonthStartMs,
  ensureCreditDays,
  sumNhCredits,
  syncNhCreditDeltas,
} from "./nhWatcherCreditDeltas.js";
import { persistNhWatcherRigHashSamplesFromPayload, readNhRigMinuteSamples } from "./nhWatcherRigHashSamples.js";
import {
  nhSpeedLogRigKey,
  syncNhSpeedLogFromNiceHash,
  upsertNhSpeedLog,
} from "./nhWatcherSpeedLog.js";
import { allocateNiceHashRigBtc, type RigShare } from "./rigBtcLedger.js";

const TOTAL_ID = "00000000-0000-0000-0000-000000000001";
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

type WatcherIn = { id: string; name: string };

type Pair = [number, number];

const boardCache = new Map<string, { at: number; body: Record<string, unknown> }>();
const boardInflight = new Map<string, Promise<Record<string, unknown>>>();
const BOARD_FRESH_MS = 45_000;
const BOARD_STALE_MS = 5 * 60_000;

function rigShares(payload: Record<string, unknown>): RigShare[] {
  const list = payload.miningRigs;
  if (!Array.isArray(list)) return [];
  const out: RigShare[] = [];
  for (const rig of list) {
    if (!rig || typeof rig !== "object") continue;
    const o = rig as { rigId?: unknown; stats?: unknown[]; profitability?: unknown };
    const rigId = typeof o.rigId === "string" ? o.rigId.trim() : "";
    if (!rigId) continue;
    const st = nhPickPrimaryMiningStat(o.stats);
    const algoField = st?.algorithm;
    const algorithm =
      algoField && typeof algoField === "object" && typeof (algoField as { enumName?: unknown }).enumName === "string"
        ? String((algoField as { enumName: string }).enumName).trim().toUpperCase()
        : "";
    const profit = Number(o.profitability);
    out.push({
      rigKey: nhSpeedLogRigKey(rigId),
      speed: nhRigSpeedAcceptedFromStats(o.stats) ?? 0,
      algorithm,
      profit: Number.isFinite(profit) && profit > 0 ? profit : 0,
    });
  }
  return out;
}

function liveRigs(payload: Record<string, unknown>): { rigId: string; algorithm: string; label: string; speed: number }[] {
  const list = payload.miningRigs;
  if (!Array.isArray(list)) return [];
  const out: { rigId: string; algorithm: string; label: string; speed: number }[] = [];
  for (const rig of list) {
    if (!rig || typeof rig !== "object") continue;
    const o = rig as { rigId?: unknown; name?: unknown; stats?: unknown[] };
    const rigId = typeof o.rigId === "string" ? o.rigId.trim() : "";
    if (!rigId) continue;
    const st = nhPickPrimaryMiningStat(o.stats);
    const algoField = st?.algorithm;
    const algorithm =
      algoField && typeof algoField === "object" && typeof (algoField as { enumName?: unknown }).enumName === "string"
        ? String((algoField as { enumName: string }).enumName).trim()
        : "";
    const name = typeof o.name === "string" && o.name.trim() ? o.name.trim() : rigId;
    out.push({ rigId, algorithm, label: name, speed: nhRigSpeedAcceptedFromStats(o.stats) ?? 0 });
  }
  return out;
}

function addPair(map: Map<number, number>, t: number, v: number) {
  if (!(v > 0) || !Number.isFinite(t)) return;
  map.set(t, (map.get(t) || 0) + v);
}

function pairsOf(map: Map<number, number>): Pair[] {
  return [...map.entries()].sort((a, b) => a[0] - b[0]);
}

function kindOf(algorithm: string, speed: number): "sha" | "scr" {
  const a = algorithm.toUpperCase();
  if (a.includes("SCRYPT")) return "scr";
  if (a.includes("SHA")) return "sha";
  return nhAcceptedSpeedLooksLikeTh(speed) ? "sha" : "scr";
}

async function readWatcherHistory(userId: number, watcherId: string): Promise<{
  rigs: Record<string, Pair[]>;
  sha: Map<number, number>;
  scr: Map<number, number>;
}> {
  const now = Date.now();
  const rows = (await db
    .prepare(
      `SELECT rig_key, sample_t, MAX(speed) AS speed, MAX(algorithm) AS algorithm
       FROM nh_watcher_rig_speed_log
       WHERE watcher_id = ? AND sample_t >= ?
         AND (rig_key LIKE '__fleet:%' OR (rig_key LIKE 'id:%' AND sample_t >= ?))
       GROUP BY rig_key, sample_t
       ORDER BY sample_t ASC`
    )
    .all(watcherId, now - WEEK_MS, now - DAY_MS)) as Array<Record<string, unknown>>;

  const rigs: Record<string, Pair[]> = {};
  const sha = new Map<number, number>();
  const scr = new Map<number, number>();
  const rigBuf = new Map<string, Pair[]>();
  for (const row of rows) {
    const key = String(row.rig_key ?? "");
    const t = Number(row.sample_t);
    const v = Number(row.speed);
    const algorithm = String(row.algorithm ?? "");
    if (!Number.isFinite(t) || !Number.isFinite(v)) continue;
    if (key.startsWith("__fleet:")) {
      const bucket = kindOf(algorithm || key.slice("__fleet:".length), v) === "sha" ? sha : scr;
      addPair(bucket, t, v);
      continue;
    }
    if (!key.startsWith("id:") || !(v > 0) || t < now - DAY_MS) continue;
    const arr = rigBuf.get(key) || [];
    arr.push([t, v]);
    rigBuf.set(key, arr);
  }

  const samples = await readNhRigMinuteSamples(userId, watcherId, now - DAY_MS);
  for (const row of samples) {
    const arr = rigBuf.get(row.rigKey) || [];
    arr.push([row.t, row.v]);
    rigBuf.set(row.rigKey, arr);
  }

  for (const [key, arr] of rigBuf) rigs[key] = arr;
  return { rigs, sha, scr };
}

async function earningsFor(userId: number, watchers: WatcherIn[]) {
  const fromKey = artDayKey(Math.min(artMonthStartMs(), Date.now() - 14 * DAY_MS));
  const days: Record<string, Record<string, number>> = {};
  const byWatcher: Record<string, number> = {};
  let since: number | null = null;
  const parts = await mapPool(watchers, 6, async (w) => {
    await ensureCreditDays(userId, w.id);
    const credited = await sumNhCredits(userId, w.id);
    const rows = (await db
      .prepare(
        `SELECT day_key, btc FROM nh_watcher_credit_days
         WHERE user_id = ? AND watcher_id = ? AND day_key >= ?`
      )
      .all(userId, w.id, fromKey)) as Array<{ day_key?: unknown; btc?: unknown }>;
    const first = (await db
      .prepare(`SELECT MIN(sample_t) AS mn FROM nh_watcher_credit_deltas WHERE user_id = ? AND watcher_id = ?`)
      .get(userId, w.id)) as { mn?: unknown } | undefined;
    return { w, lifetime: credited.lifetimeBtc, rows, mn: Number(first?.mn) };
  });
  for (const part of parts) {
    byWatcher[part.w.id] = part.lifetime;
    for (const row of part.rows) {
      const day = String(row.day_key ?? "");
      const btc = Number(row.btc);
      if (!day || !(btc > 0)) continue;
      const bucket = days[day] || (days[day] = {});
      bucket[`${part.w.id}|${part.w.name}`] = (bucket[`${part.w.id}|${part.w.name}`] || 0) + btc;
    }
    if (Number.isFinite(part.mn) && part.mn > 0 && (since == null || part.mn < since)) since = part.mn;
  }
  return { since: since ?? Date.now(), days, byWatcher };
}

async function mapPool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      const item = items[i];
      if (item === undefined) continue;
      out[i] = await fn(item);
    }
  });
  await Promise.all(workers);
  return out;
}

async function rebuildNhMonitorBoard(
  userId: number,
  watchers: WatcherIn[],
  key: string
): Promise<Record<string, unknown>> {
  const payload: Record<string, Record<string, unknown>> = {};
  const err: Record<string, string> = {};
  const live: { id: string; rigs: ReturnType<typeof liveRigs> }[] = [];
  const spotP = fetchMonitorBtcUsd();

  await mapPool(watchers, 8, async (w) => {
    const res = await fetchNiceHashExternalRigs2Only(w.id);
    if (!res.ok) {
      err[w.id] = res.message;
      return;
    }
    payload[w.id] = res.obj;
    live.push({ id: w.id, rigs: liveRigs(res.obj) });
  });

  await mapPool(live, 6, async (row) => {
    const data = payload[row.id];
    if (!data) return;
    await persistNhWatcherRigHashSamplesFromPayload(userId, row.id, data, { maintain: false }).catch(() => undefined);
    await upsertNhSpeedLog(
      userId,
      row.id,
      row.rigs.map((r) => ({
        rigKey: nhSpeedLogRigKey(r.rigId),
        label: r.label,
        t: Date.now(),
        speed: r.speed,
        algorithm: r.algorithm,
      }))
    );
  });

  // Los créditos y el reparto por equipo siguen en segundo plano: el cron ya los guarda cada minuto
  // y la respuesta del tablero no tiene que esperar otra ronda de NiceHash.
  void mapPool(live, 4, async (row) => {
    const data = payload[row.id];
    if (!data) return;
    await syncNhCreditDeltas(userId, row.id);
    await allocateNiceHashRigBtc(userId, row.id, rigShares(data)).catch(() => undefined);
  }).catch(() => undefined);

  const histById = new Map<string, Awaited<ReturnType<typeof readWatcherHistory>>>();
  await mapPool(watchers, 6, async (w) => {
    histById.set(w.id, await readWatcherHistory(userId, w.id));
  });

  const dayAgo = Date.now() - DAY_MS;
  const thin = live.filter((row) => {
    const hist = histById.get(row.id);
    if (!hist) return true;
    const rigPoints = Object.values(hist.rigs).reduce((n, pts) => n + pts.filter((p) => p[1] > 0).length, 0);
    return rigPoints < 8 || hist.sha.size + hist.scr.size < 2;
  });
  if (thin.length) {
    void mapPool(thin, 3, (row) =>
      syncNhSpeedLogFromNiceHash(userId, row.id, row.rigs, dayAgo).catch(() => undefined)
    ).catch(() => undefined);
  }

  const history: Record<string, Record<string, Pair[]>> = {};
  const totalSha = new Map<number, number>();
  const totalScr = new Map<number, number>();
  for (const w of watchers) {
    const hist = histById.get(w.id) ?? { rigs: {}, sha: new Map<number, number>(), scr: new Map<number, number>() };
    history[w.id] = {
      ...hist.rigs,
      __nhToolbarSumTh: pairsOf(hist.sha),
      __nhToolbarSumMh: pairsOf(hist.scr),
    };
    for (const [t, v] of hist.sha) addPair(totalSha, t, v);
    for (const [t, v] of hist.scr) addPair(totalScr, t, v);
  }
  history[TOTAL_ID] = {
    __nhToolbarSumTh: pairsOf(totalSha),
    __nhToolbarSumMh: pairsOf(totalScr),
  };

  const [earnings, btcUsd] = await Promise.all([earningsFor(userId, watchers), spotP]);
  const body = {
    watchers,
    payload,
    err,
    btcUsd,
    lastPoll: Date.now(),
    history,
    earnings,
  };
  boardCache.set(key, { at: Date.now(), body });
  return body;
}

export async function buildNhMonitorBoard(
  userId: number,
  watchers: WatcherIn[],
  refresh: boolean
): Promise<Record<string, unknown>> {
  const key = `${userId}|${watchers.map((w) => w.id).join(",")}`;
  const hit = boardCache.get(key);
  const age = hit ? Date.now() - hit.at : Number.POSITIVE_INFINITY;
  if (!refresh && hit && age < BOARD_FRESH_MS) return hit.body;

  const pending = boardInflight.get(key);
  if (!refresh && hit && age < BOARD_STALE_MS) {
    if (!pending) {
      const job = rebuildNhMonitorBoard(userId, watchers, key).finally(() => boardInflight.delete(key));
      boardInflight.set(key, job);
      void job.catch(() => undefined);
    }
    return hit.body;
  }
  if (pending && !refresh) return pending;

  const job = rebuildNhMonitorBoard(userId, watchers, key).finally(() => boardInflight.delete(key));
  boardInflight.set(key, job);
  return job;
}
