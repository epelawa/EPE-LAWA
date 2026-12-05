/**
 * Public Live News snapshot: the broadcast on air (if any) and the staff
 * breaking-ticker lines. Public data only. A broadcast past its automatic
 * cut-off is reported as ended even before staff press End, so viewers never
 * keep pulling minutes from an abandoned stream.
 */
import { whepUrlFromIframe } from "./whep";

export type LiveBroadcast = {
  id: string;
  title: string;
  summary: string | null;
  status: "live" | "paused" | "ended";
  iframe: string | null;
  hls: string | null;
  /** Camera broadcasts (WebRTC) play over WHEP; Cloudflare makes no HLS for them. */
  whep: string | null;
  likes: number;
  startedAt: string | null;
  maxMinutes: number;
};
export type TickerLine = { id: string; text: string; url: string | null; tone: "breaking" | "update" | "live" };
export type LiveSnapshot = { state: "ok" | "error"; broadcast: LiveBroadcast | null; ticker: TickerLine[] };

export type LiveRow = {
  id: string; title: string; summary: string | null; status: string; playback_iframe: string | null; playback_hls: string | null; source?: string | null;
  likes: number; started_at: string | null; max_minutes: number;
};

export function liveOverdue(startedAt: string | null, maxMinutes: number, now = Date.now()): boolean {
  if (!startedAt) return false;
  const started = Date.parse(startedAt);
  return Number.isFinite(started) && now - started > maxMinutes * 60_000;
}

export function toBroadcast(row: LiveRow, now = Date.now()): LiveBroadcast | null {
  if (row.status !== "live" && row.status !== "paused" && row.status !== "ended") return null;
  const status = row.status !== "ended" && liveOverdue(row.started_at, row.max_minutes, now) ? "ended" : row.status;
  return {
    id: row.id,
    title: row.title,
    summary: row.summary,
    status,
    iframe: row.playback_iframe,
    hls: row.playback_hls,
    whep: row.source === "camera" ? whepUrlFromIframe(row.playback_iframe) : null,
    likes: Math.max(0, Number(row.likes) || 0),
    startedAt: row.started_at,
    maxMinutes: row.max_minutes,
  };
}

export const LIVE_COLUMNS = "id,title,summary,status,playback_iframe,playback_hls,source,likes,started_at,max_minutes";

/** A published video replay ("Watch again"). Public only while Cloudflare keeps the video. */
export type LiveReplay = { id: string; title: string; summary: string | null; iframe: string; thumbnail: string; durationSeconds: number | null; recordedAt: string };
export type ReplayRow = { id: string; title: string; summary: string | null; replay_iframe: string | null; duration_seconds: number | null; recorded_at: string };
export const REPLAY_COLUMNS = "id,title,summary,replay_iframe,duration_seconds,recorded_at";
const REPLAY_IFRAME = /^https:\/\/[a-z0-9.-]+\.cloudflarestream\.com\/[0-9a-f]{32}\/iframe$/;

export function toReplay(row: ReplayRow): LiveReplay | null {
  if (!row.replay_iframe || !REPLAY_IFRAME.test(row.replay_iframe)) return null;
  return {
    id: row.id,
    title: row.title,
    summary: row.summary,
    iframe: row.replay_iframe,
    thumbnail: row.replay_iframe.replace(/\/iframe$/, "/thumbnails/thumbnail.jpg?time=8s&height=270"),
    durationSeconds: row.duration_seconds && row.duration_seconds > 0 ? Math.round(row.duration_seconds) : null,
    recordedAt: row.recorded_at,
  };
}
