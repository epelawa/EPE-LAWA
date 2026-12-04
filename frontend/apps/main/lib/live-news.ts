import { createClient } from "@supabase/supabase-js";
import { publicConfig } from "./supabase";
import { toBroadcast, LIVE_COLUMNS, type LiveRow, type LiveSnapshot, type TickerLine } from "./live-news-shared";

export * from "./live-news-shared";

/**
 * Always read as an anonymous visitor (no cookies): the snapshot is edge-cached
 * and shared, so it must never depend on who asked. Staff sessions would
 * otherwise see (and leak into the cache) inactive or expired ticker lines.
 */
function anonClient() {
  const { url, key } = publicConfig();
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
}

export async function getLiveSnapshot(): Promise<LiveSnapshot> {
  try {
    const db = anonClient();
    const now = new Date().toISOString();
    const [live, ticker] = await Promise.all([
      db.from("live_broadcasts").select(LIVE_COLUMNS).in("status", ["live", "paused"]).order("started_at", { ascending: false }).limit(1).maybeSingle(),
      db.from("news_ticker").select("id,text,url,tone").eq("active", true).or(`expires_at.is.null,expires_at.gt."${now}"`).order("created_at", { ascending: false }).limit(8),
    ]);
    if (live.error && ticker.error) return { state: "error", broadcast: null, ticker: [] };
    const broadcast = live.data ? toBroadcast(live.data as LiveRow) : null;
    return {
      state: "ok",
      broadcast: broadcast && broadcast.status !== "ended" ? broadcast : null,
      ticker: ((ticker.data ?? []) as TickerLine[]).filter((line) => line.text),
    };
  } catch {
    return { state: "error", broadcast: null, ticker: [] };
  }
}
