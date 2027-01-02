import { cachedLiveSnapshot } from "./live-snapshot-cache";
import { perfLog } from "./perf-log";
import { createClient } from "@supabase/supabase-js";
import { publicConfig } from "./supabase";
import { toBroadcast, LIVE_COLUMNS, type LiveReplay, type LiveRow, type LiveSnapshot, type TickerLine } from "./live-news-shared";
import { timedGlobal } from "./timed-fetch";

export * from "./live-news-shared";

/**
 * Always read as an anonymous visitor (no cookies): the snapshot is edge-cached
 * and shared, so it must never depend on who asked. Staff sessions would
 * otherwise see (and leak into the cache) inactive or expired ticker lines.
 */
function anonClient() {
  const { url, key } = publicConfig();
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: timedGlobal() });
}

export async function getLiveSnapshot(): Promise<LiveSnapshot> {
  return cachedLiveSnapshot(loadLiveSnapshot);
}

function safeDbCode(code: unknown): string {return typeof code==='string'&&/^(?:[0-9A-Z]{5}|PGRST[0-9]{3})$/.test(code)?code:'failed';}

async function loadLiveSnapshot(): Promise<LiveSnapshot> {
  try {
    const db = anonClient();
    const now = new Date().toISOString();
    const [live, ticker] = await Promise.all([
      db.from("live_broadcasts").select(LIVE_COLUMNS).in("status", ["live", "paused"]).order("started_at", { ascending: false }).limit(1).maybeSingle(),
      db.from("news_ticker").select("id,text,url,tone,expires_at").eq("active", true).or(`expires_at.is.null,expires_at.gt."${now}"`).order("created_at", { ascending: false }).limit(8),
    ]);
    if (live.error || ticker.error) {
      perfLog({ route: "/api/live", op: "snapshot", ms: 0, outcome: "error", category: live.error && ticker.error ? "both_failed" : ticker.error ? `ticker_${safeDbCode(ticker.error.code)}` : `broadcast_${safeDbCode(live.error?.code)}` });
      // A partial read is not a healthy empty feed and must never be cached.
      return { state: "error", broadcast: null, ticker: [] };
    }
    const broadcast = live.data ? toBroadcast(live.data as LiveRow) : null;
    return {
      state: "ok",
      broadcast: broadcast && broadcast.status !== "ended" ? broadcast : null,
      ticker: ((ticker.data ?? []) as Array<Omit<TickerLine, "expiresAt"> & { expires_at: string | null }>)
        .filter((line) => line.text)
        .map(({ expires_at, ...line }) => ({ ...line, expiresAt: expires_at })),
    };
  } catch {
    return { state: "error", broadcast: null, ticker: [] };
  }
}

/** Live-only product: legacy replay callers receive no media, without a database read. */
export async function getLiveReplays(_limit = 12): Promise<LiveReplay[]> {
  return [];
}
