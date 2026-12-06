import "server-only";

/**
 * Server-only Cloudflare Stream Live client for the Live News desk.
 *
 * Frugal by design — Stream bills minutes stored and minutes delivered:
 *  - ONE live input is created the first time it's needed and reused for every
 *    broadcast after that (or pin one with CLOUDFLARE_STREAM_LIVE_INPUT_UID).
 *  - The input is DISABLED whenever nothing is on air, so a forgotten encoder
 *    cannot keep streaming (and billing) after "End".
 *  - Recordings are deleted when a broadcast ends unless staff ticked "keep a
 *    recording"; a 30-day auto-delete is the backstop.
 *  - Ingest credentials (RTMPS URL + stream key) are never stored in the
 *    database; they are fetched on demand when a staff member asks to see them.
 *
 * SECURITY: the API token never leaves the server. Without configuration every
 * call fails closed with { state: "unconfigured" }.
 */

export type StreamConfig = { account: string; token: string; subdomain: string; pinnedInput: string | null };
export type Unconfigured = { state: "unconfigured" };
export type Unavailable = { state: "unavailable"; detail?: string };
export type LiveInput = { state: "ready"; uid: string; hls: string; iframe: string };
export type Ingest = { state: "ready"; rtmpsUrl: string; streamKey: string; srtUrl: string | null; webrtcUrl: string | null; connected: boolean | null };

const API = "https://api.cloudflare.com/client/v4";
const UID = /^[a-f0-9]{32}$/;

export function streamConfig(): StreamConfig | Unconfigured {
  const account = (process.env.CLOUDFLARE_STREAM_ACCOUNT_ID ?? process.env.R2_ACCOUNT_ID)?.trim();
  const token = (process.env.CLOUDFLARE_STREAM_API_TOKEN ?? process.env.CLOUDFLARE_API_TOKEN)?.trim();
  const raw = process.env.CLOUDFLARE_STREAM_CUSTOMER_SUBDOMAIN?.trim().toLowerCase();
  const subdomain = raw ? raw.replace(/^https?:\/\//, "").replace(/\/.*$/, "") : "";
  const pinned = process.env.CLOUDFLARE_STREAM_LIVE_INPUT_UID?.trim().toLowerCase() ?? "";
  if (!account || !token || !/^customer-[a-z0-9]+\.cloudflarestream\.com$/.test(subdomain)) return { state: "unconfigured" };
  return { account, token, subdomain, pinnedInput: UID.test(pinned) ? pinned : null };
}

export function playbackFor(config: Pick<StreamConfig, "subdomain">, uid: string): { hls: string; iframe: string } {
  return {
    hls: `https://${config.subdomain}/${uid}/manifest/video.m3u8`,
    iframe: `https://${config.subdomain}/${uid}/iframe`,
  };
}

/**
 * Circuit breaker for page loads. When Cloudflare times out or answers 5xx, the
 * desk's optional reads (recordings library, download checks) are skipped for a
 * minute instead of making every reload wait out the timeouts again. Actions
 * (go live, end, delete) still always try. Per server instance; best effort.
 */
const OUTAGE_PAUSE_MS = 60_000;
let outageUntil = 0;

export function cloudflareLooksDown(now = Date.now()): boolean {
  return now < outageUntil;
}

function noteOutcome(status: number): void {
  if (status === 0 || status >= 500) outageUntil = Date.now() + OUTAGE_PAUSE_MS;
  else outageUntil = 0;
}

async function call<T>(config: StreamConfig, path: string, init: RequestInit = {}, timeoutMs = 10_000): Promise<{ ok: true; result: T } | { ok: false; status: number }> {
  const result = await rawCall<T>(config, path, init, timeoutMs);
  noteOutcome(result.ok ? 200 : result.status);
  return result;
}

async function rawCall<T>(config: StreamConfig, path: string, init: RequestInit, timeoutMs: number): Promise<{ ok: true; result: T } | { ok: false; status: number }> {
  try {
    const response = await fetch(`${API}/accounts/${encodeURIComponent(config.account)}/stream${path}`, {
      ...init,
      headers: { authorization: `Bearer ${config.token}`, "content-type": "application/json", ...(init.headers ?? {}) },
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return { ok: false, status: response.status };
    const json = (await response.json()) as { success?: boolean; result?: T };
    if (json.success === false) return { ok: false, status: 502 };
    return { ok: true, result: json.result as T };
  } catch {
    return { ok: false, status: 0 };
  }
}

type RawInput = {
  uid?: string;
  enabled?: boolean;
  rtmps?: { url?: string; streamKey?: string };
  srt?: { url?: string; streamId?: string; passphrase?: string };
  webRTC?: { url?: string };
  status?: { current?: { state?: string } } | null;
};

/** Recording on (needed for live playback), auto-deleted after 30 days as a storage backstop. */
const INPUT_POLICY = {
  recording: { mode: "automatic", timeoutSeconds: 60, requireSignedURLs: false },
  deleteRecordingAfterDays: 30,
} as const;

/**
 * Returns the reusable live input, creating it only when none exists.
 * `knownUid` is the input remembered from the last broadcast in the database.
 */
export async function ensureLiveInput(knownUid: string | null): Promise<LiveInput | Unconfigured | Unavailable> {
  const config = streamConfig();
  if ("state" in config) return config;
  const reuse = config.pinnedInput ?? (knownUid && UID.test(knownUid) ? knownUid : null);
  if (reuse) {
    // Re-apply the frugal recording policy (older inputs may predate it).
    const existing = await call<RawInput>(config, `/live_inputs/${reuse}`, { method: "PUT", body: JSON.stringify(INPUT_POLICY) });
    if (existing.ok && existing.result.uid) return { state: "ready", uid: reuse, ...playbackFor(config, reuse) };
    if (config.pinnedInput) return { state: "unavailable", detail: "The pinned live input was not found in Cloudflare." };
  }
  const created = await call<RawInput>(config, "/live_inputs", {
    method: "POST",
    body: JSON.stringify({ meta: { name: "EPE LAWA Live News" }, enabled: false, ...INPUT_POLICY }),
  });
  if (!created.ok || !created.result.uid || !UID.test(created.result.uid)) return { state: "unavailable", detail: `Cloudflare refused to create a live input (${created.ok ? "no id" : created.status}).` };
  return { state: "ready", uid: created.result.uid, ...playbackFor(config, created.result.uid) };
}

/** Turns ingest on (go live / resume) or off (end) so an idle encoder can't run up minutes. */
export async function setInputEnabled(uid: string, enabled: boolean): Promise<boolean> {
  const config = streamConfig();
  if ("state" in config || !UID.test(uid)) return false;
  const result = await call<RawInput>(config, `/live_inputs/${uid}`, { method: "PUT", body: JSON.stringify({ enabled }) });
  return result.ok;
}

/** Ingest details for the encoder (OBS, Larix, Streamlabs…). Fetched on demand, never stored. */
export async function ingestDetails(uid: string): Promise<Ingest | Unconfigured | Unavailable> {
  const config = streamConfig();
  if ("state" in config) return config;
  if (!UID.test(uid)) return { state: "unavailable" };
  const result = await call<RawInput>(config, `/live_inputs/${uid}`);
  if (!result.ok || !result.result.rtmps?.url || !result.result.rtmps.streamKey) return { state: "unavailable" };
  const state = result.result.status?.current?.state;
  return {
    state: "ready",
    rtmpsUrl: result.result.rtmps.url,
    streamKey: result.result.rtmps.streamKey,
    srtUrl: result.result.srt?.url ?? null,
    webrtcUrl: whipFrom(result.result),
    connected: typeof state === "string" ? state === "connected" : null,
  };
}

/** The input's WHIP publish URL (a credential, like the stream key: never stored or logged). */
function whipFrom(raw: RawInput): string | null {
  const url = raw.webRTC?.url;
  return typeof url === "string" && /^https:\/\/[a-z0-9.-]+\.cloudflarestream\.com\/[A-Za-z0-9]+\/webRTC\/publish$/.test(url) ? url : null;
}

/**
 * WHIP URL for going live from the admin page camera (WebRTC). Fetched on demand for an
 * authorized staff member. Cloudflare plays WHIP broadcasts over WHEP (its Stream Player
 * switches automatically) and does not record them, so the page records its own copy.
 */
export async function whipUrl(uid: string): Promise<{ state: "ready"; url: string } | Unconfigured | Unavailable> {
  const config = streamConfig();
  if ("state" in config) return config;
  if (!UID.test(uid)) return { state: "unavailable" };
  const result = await call<RawInput>(config, `/live_inputs/${uid}`);
  const url = result.ok ? whipFrom(result.result) : null;
  return url ? { state: "ready", url } : { state: "unavailable", detail: "Cloudflare did not return a WebRTC (WHIP) URL for this input." };
}

/** Whether an encoder is currently sending to the input (null when Cloudflare doesn't say). */
export async function inputConnected(uid: string): Promise<boolean | null> {
  const config = streamConfig();
  if ("state" in config || !UID.test(uid)) return null;
  // Short timeout: the desk renders this on every reload and must not hang on a slow API.
  const result = await call<RawInput>(config, `/live_inputs/${uid}`, {}, 2_500);
  const state = result.ok ? result.result.status?.current?.state : undefined;
  return typeof state === "string" ? state === "connected" : null;
}

/**
 * Deletes recordings the input made inside one broadcast's window
 * [since, until] so they stop accruing storage minutes. The caller makes
 * `since` the later of the broadcast's creation and the previous broadcast's
 * end on this input, so recordings of earlier broadcasts (possibly kept on
 * purpose) fall outside the window and are left alone. Both bounds must parse,
 * or nothing is deleted.
 */
export async function deleteRecordings(uid: string, since: string | null, until: string | null = null): Promise<number> {
  const config = streamConfig();
  if ("state" in config || !UID.test(uid)) return 0;
  const list = await call<Array<{ uid?: string; created?: string }>>(config, `/live_inputs/${uid}/videos`);
  if (!list.ok || !Array.isArray(list.result)) return 0;
  const after = since ? Date.parse(since) : NaN;
  if (!Number.isFinite(after)) return 0; // never delete without a known window
  const before = until ? Date.parse(until) : NaN;
  if (!Number.isFinite(before) || before < after) return 0;
  let removed = 0;
  // The input's own list is newest first and holds every recording it made; a broadcast rarely has more
  // than a handful (one per encoder reconnect), 100 is a safety cap on API calls.
  for (const video of list.result.slice(0, 100)) {
    if (!video.uid || !UID.test(video.uid) || !video.created) continue;
    const created = Date.parse(video.created);
    if (!Number.isFinite(created) || created < after || created > before) continue;
    const gone = await call<unknown>(config, `/${video.uid}`, { method: "DELETE" });
    if (gone.ok) removed += 1;
  }
  return removed;
}

export type Recording = { uid: string; created: string; duration: number };
export type AudioDownload = { status: "ready" | "inprogress" | "error"; url: string | null; percent: number };

/** Recordings the input made inside [since, until], longest first (for offering a past show). */
export async function recordingsInWindow(uid: string, since: string, until: string): Promise<Recording[]> {
  const config = streamConfig();
  if ("state" in config || !UID.test(uid)) return [];
  const after = Date.parse(since);
  const before = Date.parse(until);
  if (!Number.isFinite(after) || !Number.isFinite(before) || before < after) return [];
  const list = await call<Array<{ uid?: string; created?: string; duration?: number }>>(config, `/live_inputs/${uid}/videos`);
  if (!list.ok || !Array.isArray(list.result)) return [];
  return list.result.slice(0, 100).flatMap((video) => {
    if (!video.uid || !UID.test(video.uid) || !video.created) return [];
    const created = Date.parse(video.created);
    if (!Number.isFinite(created) || created < after || created > before) return [];
    return [{ uid: video.uid, created: video.created, duration: Math.max(0, Math.round(Number(video.duration) || 0)) }];
  }).sort((a, b) => b.duration - a.duration);
}

function audioFrom(result: unknown): AudioDownload | null {
  const audio = (result as { audio?: { status?: string; url?: string; percentComplete?: number } } | null)?.audio;
  if (!audio || (audio.status !== "ready" && audio.status !== "inprogress" && audio.status !== "error")) return null;
  const url = typeof audio.url === "string" && /^https:\/\/[a-z0-9.-]+\.cloudflarestream\.com\/[0-9a-f]{32}\/downloads\/audio\.m4a$/.test(audio.url) ? audio.url : null;
  return { status: audio.status, url, percent: Math.max(0, Math.min(100, Number(audio.percentComplete) || 0)) };
}

/**
 * Asks Cloudflare for an audio-only M4A of a recording (POST /downloads/audio).
 * Audio is a fraction of the video size, so offline listeners download far less.
 * Each download is billed by Cloudflare as minutes served, like one viewing.
 */
export async function createAudioDownload(videoUid: string): Promise<AudioDownload | null> {
  const config = streamConfig();
  if ("state" in config || !UID.test(videoUid)) return null;
  const result = await call<unknown>(config, `/${videoUid}/downloads/audio`, { method: "POST" });
  return result.ok ? audioFrom(result.result) : null;
}

export async function audioDownloadStatus(videoUid: string): Promise<AudioDownload | null> {
  const config = streamConfig();
  if ("state" in config || !UID.test(videoUid)) return null;
  const result = await call<unknown>(config, `/${videoUid}/downloads`, {}, 2_500);
  return result.ok ? audioFrom(result.result) : null;
}

// ---- Recordings library (encoder recordings + camera uploads) ---------------------------

/** Days a recording is kept at Cloudflare, for both kinds (matches deleteRecordingAfterDays). */
export const KEEP_DAYS = 30;
/** Cloudflare tags camera uploads with this meta value so the library can find them. */
export const CAMERA_META = "epelawa-live-camera";

export type LibraryVideo = {
  uid: string;
  created: string;
  duration: number;
  /** ready = playable; processing = Cloudflare still encoding; live = encoder recording in progress. */
  state: "ready" | "processing" | "live" | "error";
  percent: number;
  liveInput: string | null;
  broadcastId: string | null;
  name: string | null;
  sizeBytes: number | null;
  deletesAt: string | null;
};

type RawVideo = {
  uid?: string; created?: string; duration?: number; readyToStream?: boolean; size?: number;
  status?: { state?: string; pctComplete?: string | number } | null; liveInput?: string | null;
  meta?: Record<string, unknown> | null; scheduledDeletion?: string | null;
};

function toLibraryVideo(video: RawVideo): LibraryVideo | null {
  if (!video.uid || !UID.test(video.uid) || !video.created || !Number.isFinite(Date.parse(video.created))) return null;
  const raw = video.status?.state ?? "";
  const state: LibraryVideo["state"] = raw === "live-inprogress" ? "live" : raw === "error" ? "error" : video.readyToStream ? "ready" : "processing";
  const broadcast = typeof video.meta?.broadcast === "string" && /^[0-9a-f-]{36}$/i.test(video.meta.broadcast) ? video.meta.broadcast : null;
  return {
    uid: video.uid,
    created: video.created,
    duration: Math.max(0, Math.round(Number(video.duration) || 0)),
    state,
    percent: Math.max(0, Math.min(100, Math.round(Number(video.status?.pctComplete) || 0))),
    liveInput: typeof video.liveInput === "string" && UID.test(video.liveInput) ? video.liveInput : null,
    broadcastId: broadcast,
    name: typeof video.meta?.name === "string" ? video.meta.name.slice(0, 160) : null,
    sizeBytes: Number.isFinite(Number(video.size)) && Number(video.size) > 0 ? Number(video.size) : null,
    deletesAt: typeof video.scheduledDeletion === "string" ? video.scheduledDeletion : null,
  };
}

/**
 * One API call per page load: the account's videos from the last KEEP_DAYS + 1 days,
 * kept when they are a recording of one of our live inputs, a camera upload, or a
 * uid the database already knows. Short timeout: the desk must never hang on it.
 */
export async function listLibrary(inputs: string[], known: string[]): Promise<{ state: "ready"; videos: LibraryVideo[] } | Unconfigured | Unavailable> {
  const config = streamConfig();
  if ("state" in config) return config;
  if (cloudflareLooksDown()) return { state: "unavailable" };
  const start = new Date(Date.now() - (KEEP_DAYS + 1) * 86_400_000).toISOString();
  const result = await call<RawVideo[]>(config, `?asc=false&start=${encodeURIComponent(start)}`, {}, 4_000);
  if (!result.ok || !Array.isArray(result.result)) return { state: "unavailable" };
  const ours = new Set(inputs.filter((uid) => UID.test(uid)));
  const knownSet = new Set(known);
  const videos = result.result.slice(0, 200).flatMap((raw) => {
    const video = toLibraryVideo(raw);
    if (!video) return [];
    const mine = (video.liveInput && ours.has(video.liveInput)) || raw.meta?.epelawa === CAMERA_META || knownSet.has(video.uid);
    return mine ? [video] : [];
  });
  return { state: "ready", videos: videos.slice(0, 60) };
}

export async function videoDetails(uid: string): Promise<LibraryVideo | null> {
  const config = streamConfig();
  if ("state" in config || !UID.test(uid)) return null;
  const result = await call<RawVideo>(config, `/${uid}`);
  return result.ok ? toLibraryVideo(result.result) : null;
}

export function videoPlayback(uid: string): { iframe: string; hls: string; thumbnail: string } | null {
  const config = streamConfig();
  if ("state" in config || !UID.test(uid)) return null;
  return {
    iframe: `https://${config.subdomain}/${uid}/iframe`,
    hls: `https://${config.subdomain}/${uid}/manifest/video.m3u8`,
    thumbnail: `https://${config.subdomain}/${uid}/thumbnails/thumbnail.jpg?time=8s&height=270`,
  };
}

/** Deletes one video at Cloudflare (stops its storage minutes). */
export async function deleteVideo(uid: string): Promise<boolean> {
  const config = streamConfig();
  if ("state" in config || !UID.test(uid)) return false;
  const result = await call<unknown>(config, `/${uid}`, { method: "DELETE" });
  return result.ok || result.status === 404;
}

/**
 * Starts a resumable (tus) direct upload for a camera recording. The browser sends the
 * file straight to Cloudflare in chunks with the one-time URL, so it never passes through
 * our servers and survives a flaky connection. The API token stays here.
 */
export async function createCameraUpload(input: { bytes: number; name: string; broadcastId: string }): Promise<{ state: "ready"; uploadUrl: string; uid: string } | Unconfigured | Unavailable> {
  const config = streamConfig();
  if ("state" in config) return config;
  if (!Number.isFinite(input.bytes) || input.bytes <= 0 || input.bytes > 30 * 1024 ** 3) return { state: "unavailable", detail: "That recording size is not accepted." };
  const b64 = (value: string) => Buffer.from(value, "utf8").toString("base64");
  const metadata = [
    `name ${b64(input.name.slice(0, 160))}`,
    `maxDurationSeconds ${b64(String(6 * 3600))}`,
    `expiry ${b64(new Date(Date.now() + 6 * 3_600_000).toISOString())}`,
  ].join(",");
  try {
    const response = await fetch(`${API}/accounts/${encodeURIComponent(config.account)}/stream?direct_user=true`, {
      method: "POST",
      headers: { authorization: `Bearer ${config.token}`, "Tus-Resumable": "1.0.0", "Upload-Length": String(Math.round(input.bytes)), "Upload-Metadata": metadata },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    const location = response.headers.get("location") ?? "";
    const uid = (response.headers.get("stream-media-id") ?? "").toLowerCase();
    if (!response.ok || !/^https:\/\/[a-z0-9.-]+\.(cloudflarestream\.com|videodelivery\.net)\//.test(location) || !UID.test(uid)) {
      return { state: "unavailable", detail: `Cloudflare refused the upload (${response.status}).` };
    }
    return { state: "ready", uploadUrl: location, uid };
  } catch {
    return { state: "unavailable", detail: "Cloudflare could not be reached." };
  }
}

/** Tags a finished camera upload and schedules its deletion KEEP_DAYS from now (storage backstop). */
export async function finishCameraUpload(uid: string, name: string, broadcastId: string): Promise<boolean> {
  const config = streamConfig();
  if ("state" in config || !UID.test(uid)) return false;
  const result = await call<unknown>(config, `/${uid}`, {
    method: "POST",
    body: JSON.stringify({
      meta: { name: name.slice(0, 160), epelawa: CAMERA_META, broadcast: broadcastId },
      scheduledDeletion: new Date(Date.now() + KEEP_DAYS * 86_400_000).toISOString(),
    }),
  });
  return result.ok;
}
