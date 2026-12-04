/**
 * Live News — pure helpers shared by the hook, the screen and tests.
 * No React, no Expo imports.
 */

export type LiveStatus = "live" | "paused" | "ended";
export type LiveBroadcast = {
  id: string;
  title: string;
  summary: string | null;
  status: LiveStatus;
  hls: string | null;
  likes: number;
  startedAt: string | null;
  maxMinutes: number;
};
export type TickerTone = "breaking" | "update" | "live";
export type TickerLine = { id: string; text: string; url: string | null; tone: TickerTone };
export type LiveSnapshot = { broadcast: LiveBroadcast | null; ticker: TickerLine[] };

export type LiveRow = {
  id: string;
  title: string;
  summary: string | null;
  status: string;
  playback_hls: string | null;
  likes: number | null;
  started_at: string | null;
  max_minutes: number | null;
};

export const LIVE_COLUMNS = "id,title,summary,status,playback_hls,likes,started_at,max_minutes";
export const LIVE_TOPIC = "live-news";
export const LIVE_QUERY_KEY = ["live-news"] as const;

const HLS = /^https:\/\/[a-z0-9.-]+\.cloudflarestream\.com\//;

/** A broadcast past its automatic cut-off counts as ended, even before staff press End. */
export function isOverdue(startedAt: string | null, maxMinutes: number, now = Date.now()): boolean {
  if (!startedAt) return false;
  const started = Date.parse(startedAt);
  return Number.isFinite(started) && now - started > maxMinutes * 60_000;
}

export function toBroadcast(row: LiveRow | null | undefined, now = Date.now()): LiveBroadcast | null {
  if (!row || typeof row.id !== "string") return null;
  if (row.status !== "live" && row.status !== "paused" && row.status !== "ended") return null;
  const maxMinutes = Number(row.max_minutes) || 90;
  const status: LiveStatus = row.status !== "ended" && isOverdue(row.started_at, maxMinutes, now) ? "ended" : row.status;
  return {
    id: row.id,
    title: String(row.title ?? "EPE LAWA Live"),
    summary: row.summary ?? null,
    status,
    hls: row.playback_hls && HLS.test(row.playback_hls) ? row.playback_hls : null,
    likes: Math.max(0, Number(row.likes) || 0),
    startedAt: row.started_at,
    maxMinutes,
  };
}

export function cleanTicker(rows: unknown): TickerLine[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const r = row as Partial<TickerLine>;
    if (typeof r.id !== "string" || typeof r.text !== "string" || !r.text.trim()) return [];
    const tone: TickerTone = r.tone === "update" || r.tone === "live" ? r.tone : "breaking";
    const url = typeof r.url === "string" && r.url.startsWith("/") ? r.url : null;
    return [{ id: r.id, text: r.text.trim(), url, tone }];
  }).slice(0, 8);
}

export function onAirFor(startedAt: string | null, now = Date.now()): string {
  if (!startedAt) return "";
  const minutes = Math.max(0, Math.floor((now - Date.parse(startedAt)) / 60_000));
  if (!Number.isFinite(minutes)) return "";
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** Ticker links point at website paths; map the ones the app can open natively. */
export function tickerRoute(url: string | null): string | null {
  if (!url) return null;
  const article = /^\/news\/([A-Za-z0-9-]+)\/?$/.exec(url);
  if (article) return `/article/${article[1]}`;
  if (url === "/live") return "/live";
  const thread = /^\/forum\/(?:thread\/)?([A-Za-z0-9-]+)\/?$/.exec(url);
  if (thread) return `/thread/${thread[1]}`;
  return null;
}
