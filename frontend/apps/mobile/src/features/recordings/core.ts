/**
 * Past shows (recorded Live News broadcasts offered as downloads) — pure helpers.
 * Unit-tested in frontend/tests/mobile-data.test.mjs.
 */
export type Recording = {
  id: string;
  title: string;
  summary: string | null;
  audioUrl: string;
  durationSeconds: number | null;
  recordedAt: string;
  expiresAt: string;
};

export type RecordingRow = {
  id?: unknown;
  title?: unknown;
  summary?: unknown;
  audio_url?: unknown;
  duration_seconds?: unknown;
  recorded_at?: unknown;
  expires_at?: unknown;
};

export const RECORDING_COLUMNS = "id,title,summary,audio_url,duration_seconds,recorded_at,expires_at";
const AUDIO_URL = /^https:\/\/[a-z0-9.-]+\.cloudflarestream\.com\/[0-9a-f]{32}\/downloads\/audio\.m4a$/;
const ID = /^[0-9a-f-]{36}$/i;

export function toRecording(row: RecordingRow | null | undefined): Recording | null {
  if (!row || typeof row.id !== "string" || !ID.test(row.id)) return null;
  if (typeof row.audio_url !== "string" || !AUDIO_URL.test(row.audio_url)) return null;
  if (typeof row.recorded_at !== "string" || typeof row.expires_at !== "string") return null;
  const title = typeof row.title === "string" && row.title.trim() ? row.title.trim().slice(0, 160) : "EPE LAWA Live";
  const duration = Number(row.duration_seconds);
  return {
    id: row.id,
    title,
    summary: typeof row.summary === "string" && row.summary.trim() ? row.summary.trim() : null,
    audioUrl: row.audio_url,
    durationSeconds: Number.isFinite(duration) && duration > 0 ? Math.round(duration) : null,
    recordedAt: row.recorded_at,
    expiresAt: row.expires_at,
  };
}

export function formatDuration(seconds: number | null | undefined): string {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  if (!total) return "";
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * Rough size of the M4A before downloading (Cloudflare's audio downloads are
 * AAC at about 128 kbit/s). Shown as "about …" and replaced by the exact size
 * as soon as the server reports it.
 */
export function approxDownloadBytes(seconds: number | null | undefined): number | null {
  const n = Number(seconds);
  return Number.isFinite(n) && n > 0 ? Math.round((n * 128_000) / 8) : null;
}

export function percent(written: number, total: number): number {
  if (!(total > 0) || !(written >= 0)) return 0;
  return Math.max(0, Math.min(100, Math.floor((written / total) * 100)));
}

/** File name for a downloaded show: the id only (never user text). */
export function fileNameFor(id: string): string {
  return `${id.replace(/[^0-9a-f-]/gi, "")}.m4a`;
}
