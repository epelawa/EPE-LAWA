import { createClient } from "@supabase/supabase-js";
import { publicConfig } from "./supabase";
import { toBroadcast, toReplay, LIVE_COLUMNS, REPLAY_COLUMNS, type LiveReplay, type LiveRow, type LiveSnapshot, type ReplayRow, type TickerLine } from "./live-news-shared";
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
  try {
    const db = anonClient();
    const now = new Date().toISOString();
    const [live, ticker] = await Promise.all([
      db.from("live_broadcasts").select(LIVE_COLUMNS).in("status", ["live", "paused"]).order("started_at", { ascending: false }).limit(1).maybeSingle(),
      db.from("news_ticker").select("id,text,url,tone,expires_at").eq("active", true).or(`expires_at.is.null,expires_at.gt."${now}"`).order("created_at", { ascending: false }).limit(8),
    ]);
    if (live.error && ticker.error) return { state: "error", broadcast: null, ticker: [] };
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

/** "Watch again": the latest published replays (RLS hides unpublished and expired ones). One small read. */
export async function getLiveReplays(limit = 12): Promise<LiveReplay[]> {
  try {
    const { data, error } = await anonClient().from("live_recordings").select(REPLAY_COLUMNS).eq("replay", true)
      .gt("expires_at", new Date().toISOString()).order("recorded_at", { ascending: false }).limit(limit);
    if (error || !data) return [];
    return (data as ReplayRow[]).flatMap((row) => toReplay(row) ?? []);
  } catch {
    return [];
  }
}
