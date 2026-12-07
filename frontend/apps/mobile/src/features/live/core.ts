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
  /** HLS playlist — encoder broadcasts only (played natively by expo-video). */
  hls: string | null;
  /** How the broadcast reaches Cloudflare. Camera (WebRTC) broadcasts have no HLS; they play in the Stream Player frame. */
  source: "encoder" | "camera";
  /** Cloudflare Stream Player page; plays camera broadcasts over WebRTC (WHEP). */
  iframe: string | null;
  likes: number;
  startedAt: string | null;
  maxMinutes: number;
};
export type TickerTone = "breaking" | "update" | "live";
export type TickerLine = { id: string; text: string; url: string | null; tone: TickerTone; expiresAt: string | null };
export type LiveSnapshot = { broadcast: LiveBroadcast | null; ticker: TickerLine[] };

export type LiveRow = {
  id: string;
  title: string;
  summary: string | null;
  status: string;
  playback_hls: string | null;
  source?: string | null;
  playback_iframe?: string | null;
  likes: number | null;
  started_at: string | null;
  max_minutes: number | null;
};

export const LIVE_COLUMNS = "id,title,summary,status,playback_hls,source,playback_iframe,likes,started_at,max_minutes";
export const LIVE_TOPIC = "live-news";
export const LIVE_QUERY_KEY = ["live-news"] as const;

const HLS = /^https:\/\/[a-z0-9.-]+\.cloudflarestream\.com\//;
const IFRAME = /^https:\/\/[a-z0-9.-]+\.cloudflarestream\.com\/[0-9a-f]{32}\/iframe$/;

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
    hls: row.source !== "camera" && row.playback_hls && HLS.test(row.playback_hls) ? row.playback_hls : null,
    source: row.source === "camera" ? "camera" : "encoder",
    iframe: row.playback_iframe && IFRAME.test(row.playback_iframe) ? row.playback_iframe : null,
    likes: Math.max(0, Number(row.likes) || 0),
    startedAt: row.started_at,
    maxMinutes,
  };
}

export function cleanTicker(rows: unknown): TickerLine[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const r = row as Partial<TickerLine> & { expires_at?: unknown };
    if (typeof r.id !== "string" || typeof r.text !== "string" || !r.text.trim()) return [];
    const tone: TickerTone = r.tone === "update" || r.tone === "live" ? r.tone : "breaking";
    const url = typeof r.url === "string" && r.url.startsWith("/") ? r.url : null;
    const rawExpiry = typeof r.expires_at === "string" ? r.expires_at : typeof r.expiresAt === "string" ? r.expiresAt : null;
    const expiresAt = rawExpiry && Number.isFinite(Date.parse(rawExpiry)) ? rawExpiry : null;
    return [{ id: r.id, text: r.text.trim(), url, tone, expiresAt }];
  }).slice(0, 8);
}

/** Lines still showing at `now`: a headline past its expiry leaves open screens on time. */
export function activeTicker(lines: readonly TickerLine[], now = Date.now()): TickerLine[] {
  return lines.filter((line) => !line.expiresAt || Date.parse(line.expiresAt) > now);
}

/** When the next headline expires (ms since epoch), or null. */
export function nextTickerExpiry(lines: readonly TickerLine[], now = Date.now()): number | null {
  let next: number | null = null;
  for (const line of lines) {
    const ends = line.expiresAt ? Date.parse(line.expiresAt) : NaN;
    if (Number.isFinite(ends) && ends > now && (next === null || ends < next)) next = ends;
  }
  return next;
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
  // The forum is gone: old forum ticker links open the Square chat hub.
  if (/^\/forum(?:\/|$)/.test(url)) return "/(tabs)/square";
  const chat = /^\/chats\/([0-9a-f-]{36})\/?$/i.exec(url);
  if (chat) return `/chats/${chat[1].toLowerCase()}`;
  return null;
}

/** How this broadcast can be played in the app: native HLS, the WebRTC Stream Player frame, or not at all. */
export function playableAs(broadcast: Pick<LiveBroadcast, "source" | "hls" | "iframe"> | null | undefined): "hls" | "webrtc" | null {
  if (!broadcast) return null;
  if (broadcast.source === "camera") return broadcast.iframe ? "webrtc" : null;
  return broadcast.hls ? "hls" : null;
}

/**
 * Stream Player address for the in-app WebView: autoplay, optional mute, no letterbox,
 * and our brand colour. Only Cloudflare player pages are accepted.
 */
export function playerUrl(iframe: string, muted: boolean): string | null {
  if (!IFRAME.test(iframe)) return null;
  return `${iframe}?autoplay=true&muted=${muted ? "true" : "false"}&letterboxColor=transparent&preload=none`;
}

/** A published video replay ("Watch again"); public only while Cloudflare keeps the video. */
export type LiveReplay = { id: string; title: string; iframe: string; thumbnail: string; durationSeconds: number | null; recordedAt: string };
export const REPLAY_COLUMNS = "id,title,replay_iframe,duration_seconds,recorded_at";
export const REPLAYS_QUERY_KEY = ["live-replays"] as const;

export function toReplays(rows: unknown): LiveReplay[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const r = row as { id?: unknown; title?: unknown; replay_iframe?: unknown; duration_seconds?: unknown; recorded_at?: unknown };
    if (typeof r.id !== "string" || typeof r.replay_iframe !== "string" || !IFRAME.test(r.replay_iframe)) return [];
    const seconds = Number(r.duration_seconds);
    return [{
      id: r.id,
      title: typeof r.title === "string" && r.title.trim() ? r.title.trim() : "EPE LAWA Live",
      iframe: r.replay_iframe,
      thumbnail: r.replay_iframe.replace(/\/iframe$/, "/thumbnails/thumbnail.jpg?time=8s&height=270"),
      durationSeconds: Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds) : null,
      recordedAt: typeof r.recorded_at === "string" ? r.recorded_at : "",
    }];
  }).slice(0, 12);
}

export function replayLength(seconds: number | null): string {
  if (!seconds) return "";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}
