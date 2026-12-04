import { createClient } from "./supabase";
import { toBroadcast, LIVE_COLUMNS, type LiveRow, type LiveSnapshot, type TickerLine } from "./live-news-shared";

export * from "./live-news-shared";

export async function getLiveSnapshot(): Promise<LiveSnapshot> {
  try {
    const db = await createClient();
    const [live, ticker] = await Promise.all([
      db.from("live_broadcasts").select(LIVE_COLUMNS).in("status", ["live", "paused"]).order("started_at", { ascending: false }).limit(1).maybeSingle(),
      db.from("news_ticker").select("id,text,url,tone").order("created_at", { ascending: false }).limit(8),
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
