/**
 * Browser-only helpers for the Live studio: WebRTC (WHIP) publishing to Cloudflare
 * Stream, in-browser recording, and resumable (tus) upload of that recording.
 * No dependencies — native WebRTC, MediaRecorder and fetch.
 */

export type Quality = "saver" | "standard" | "high";

export const QUALITY: Record<Quality, { label: string; width: number; height: number; fps: number; sendBps: number; recordBps: number }> = {
  saver: { label: "Data saver · 360p", width: 640, height: 360, fps: 24, sendBps: 700_000, recordBps: 500_000 },
  standard: { label: "Standard · 720p", width: 1280, height: 720, fps: 30, sendBps: 1_800_000, recordBps: 1_000_000 },
  high: { label: "High · 1080p", width: 1920, height: 1080, fps: 30, sendBps: 3_500_000, recordBps: 2_000_000 },
};

export type Facing = "user" | "environment";

/**
 * Video constraints. `strict` asks for exactly the chosen side (phones then never hand
 * back the front camera when the back one was asked for); laptops with a single camera
 * have no "environment" camera, so callers retry with strict = false.
 */
export function videoConstraints(quality: Quality, cameraId: string | null, facing: Facing, strict = true): MediaTrackConstraints {
  const q = QUALITY[quality];
  return {
    ...(cameraId ? { deviceId: { exact: cameraId } } : { facingMode: strict ? { exact: facing } : { ideal: facing } }),
    width: { ideal: q.width },
    height: { ideal: q.height },
    frameRate: { ideal: q.fps, max: 30 },
  };
}

export function audioConstraints(micId: string | null): MediaTrackConstraints {
  return {
    ...(micId ? { deviceId: { exact: micId } } : {}),
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  };
}

export function cameraConstraints(quality: Quality, cameraId: string | null, facing: Facing, micId: string | null, strict = true): MediaStreamConstraints {
  return { video: videoConstraints(quality, cameraId, facing, strict), audio: audioConstraints(micId) };
}

function noSuchCamera(error: unknown): boolean {
  return error instanceof DOMException && (error.name === "OverconstrainedError" || error.name === "NotFoundError");
}

/**
 * Opens camera (and microphone when asked). The back camera is the default; a device
 * without one (most laptops) falls back to its only camera instead of failing.
 */
export async function openMedia(kind: "both" | "video" | "audio", quality: Quality, cameraId: string | null, facing: Facing, micId: string | null): Promise<MediaStream> {
  const ask = (strict: boolean): MediaStreamConstraints => ({
    video: kind === "audio" ? false : videoConstraints(quality, cameraId, facing, strict),
    audio: kind === "video" ? false : audioConstraints(micId),
  });
  try {
    return await navigator.mediaDevices.getUserMedia(ask(true));
  } catch (error) {
    if (kind === "audio" || cameraId || !noSuchCamera(error)) throw error;
    return await navigator.mediaDevices.getUserMedia(ask(false));
  }
}

/** Plain-language reason for a getUserMedia failure. */
export function cameraError(error: unknown): { message: string; reload: boolean } {
  const name = error instanceof DOMException ? error.name : "";
  const blockedByPolicy = typeof document !== "undefined"
    && (document as Document & { featurePolicy?: { allowsFeature?: (f: string) => boolean } }).featurePolicy?.allowsFeature?.("camera") === false;
  if (blockedByPolicy) return { message: "This page was opened before the camera was allowed. Reload it once to use the camera.", reload: true };
  if (name === "NotAllowedError" || name === "SecurityError") return { message: "Camera or microphone permission was refused. Allow both in the browser’s site settings (the lock icon), then try again.", reload: false };
  if (name === "NotFoundError" || name === "OverconstrainedError") return { message: "No camera or microphone was found. Plug one in, or pick another device below.", reload: false };
  if (name === "NotReadableError" || name === "AbortError") return { message: "The camera did not start. Press Start camera again; if it keeps failing, close other apps that film (video calls, the camera app) and try once more.", reload: false };
  if (typeof navigator !== "undefined" && !navigator.mediaDevices?.getUserMedia) return { message: "This browser cannot use the camera here. Use Chrome, Edge, Firefox or Safari over https.", reload: false };
  return { message: "The camera could not start. Try again, or pick another device.", reload: false };
}

// ---- WHIP ------------------------------------------------------------------------------

export type WhipSession = {
  pc: RTCPeerConnection;
  /** Swap the camera or microphone without reconnecting (viewers see no gap). */
  replace: (track: MediaStreamTrack) => Promise<void>;
  close: () => Promise<void>;
};

function iceGathered(pc: RTCPeerConnection, timeoutMs: number): Promise<void> {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => { pc.removeEventListener("icegatheringstatechange", check); clearTimeout(timer); resolve(); };
    const check = () => { if (pc.iceGatheringState === "complete") done(); };
    const timer = setTimeout(done, timeoutMs);
    pc.addEventListener("icegatheringstatechange", check);
  });
}

/**
 * Cloudflare's WebRTC ingest takes VP8, VP9 and H264 Constrained Baseline 3.1
 * (profile-level-id=42e01f). Put those first (VP8 is the most widely encoded in
 * hardware and software) and drop the rest, so no browser offers only a codec
 * Cloudflare cannot take (e.g. H264 High on some Safari builds, or AV1).
 */
function codecRank(codec: { mimeType: string; sdpFmtpLine?: string }): number {
  const mime = codec.mimeType.toLowerCase();
  if (mime === "video/vp8") return 0;
  if (mime === "video/h264") return /profile-level-id=42e01f/i.test(codec.sdpFmtpLine ?? "") && /packetization-mode=1/.test(codec.sdpFmtpLine ?? "") ? 1 : 9;
  if (mime === "video/vp9") return /profile-id=(?!0)/.test(codec.sdpFmtpLine ?? "") ? 9 : 2;
  if (mime === "video/rtx" || mime === "video/red" || mime === "video/ulpfec") return 3;
  return 9;
}

function preferSupportedCodecs(transceiver: RTCRtpTransceiver): void {
  if (typeof transceiver.setCodecPreferences !== "function") return;
  for (const source of [RTCRtpSender, RTCRtpReceiver]) {
    const codecs = source.getCapabilities?.("video")?.codecs ?? [];
    const preferred = codecs.filter((codec) => codecRank(codec) < 9).sort((a, b) => codecRank(a) - codecRank(b));
    if (!preferred.some((codec) => codecRank(codec) <= 2)) continue;
    try {
      transceiver.setCodecPreferences(preferred);
      return;
    } catch {
      // Older browsers validate against the receiver list: try that next.
    }
  }
}

/**
 * Publishes a camera stream to a Cloudflare live input over WHIP. Viewers (website,
 * app and the studio's Viewer view) play it over WHEP.
 */
export async function whipPublish(url: string, stream: MediaStream, maxVideoBps: number): Promise<WhipSession> {
  const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }], bundlePolicy: "max-bundle" });
  for (const track of stream.getTracks()) {
    const transceiver = pc.addTransceiver(track, { direction: "sendonly", streams: [stream], ...(track.kind === "video" ? { sendEncodings: [{ maxBitrate: maxVideoBps }] } : {}) });
    if (track.kind === "video") preferSupportedCodecs(transceiver);
  }
  try {
    await pc.setLocalDescription(await pc.createOffer());
    await iceGathered(pc, 2_500);
    const response = await fetch(url, { method: "POST", headers: { "content-type": "application/sdp" }, body: pc.localDescription?.sdp ?? "", signal: AbortSignal.timeout(15_000) });
    if (response.status !== 201 && response.status !== 200) throw new Error(`Cloudflare answered ${response.status}`);
    const location = response.headers.get("location");
    const resource = location ? new URL(location, url).href : null;
    await pc.setRemoteDescription({ type: "answer", sdp: await response.text() });
    return {
      pc,
      replace: async (track) => {
        const sender = pc.getSenders().find((s) => s.track?.kind === track.kind);
        await sender?.replaceTrack(track);
      },
      close: async () => {
        pc.close();
        // Ending the WHIP session tells Cloudflare at once; disabling the input (End) is the backstop.
        if (resource) await fetch(resource, { method: "DELETE" }).catch(() => undefined);
      },
    };
  } catch (error) {
    pc.close();
    throw error;
  }
}

/** Outgoing video bitrate (kbps) between two getStats() calls. */
export async function sentBytes(pc: RTCPeerConnection): Promise<number> {
  let bytes = 0;
  try {
    const stats = await pc.getStats();
    stats.forEach((report) => {
      if (report.type === "outbound-rtp" && (report as RTCOutboundRtpStreamStats).kind === "video") bytes += Number((report as RTCOutboundRtpStreamStats).bytesSent) || 0;
    });
  } catch {
    // closed
  }
  return bytes;
}

// ---- Recording -------------------------------------------------------------------------

export function recorderMime(): string {
  if (typeof MediaRecorder === "undefined") return "";
  for (const type of ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4;codecs=avc1,mp4a", "video/mp4"]) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return "";
}

export function fileExtension(mime: string): string {
  return mime.startsWith("video/mp4") ? "mp4" : "webm";
}

export type RecordingPart = { blob: Blob; mime: string; startedAt: number };

/**
 * Records one part. A part ends when the camera or microphone changes (browsers stop a
 * recorder whose tracks change), so a broadcast can have several parts.
 */
export function startRecorder(stream: MediaStream, quality: Quality, onBytes: (n: number) => void) {
  const mime = recorderMime();
  const recorder = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: QUALITY[quality].recordBps, audioBitsPerSecond: 96_000 });
  const chunks: Blob[] = [];
  const startedAt = Date.now();
  recorder.ondataavailable = (event) => {
    if (event.data.size) {
      chunks.push(event.data);
      onBytes(event.data.size);
    }
  };
  const stopped = new Promise<RecordingPart | null>((resolve) => {
    recorder.onstop = () => resolve(chunks.length ? { blob: new Blob(chunks, { type: mime || chunks[0]?.type || "video/webm" }), mime: mime || chunks[0]?.type || "video/webm", startedAt } : null);
  });
  // A slice every 4 s: a crash loses at most a few seconds, and memory grows smoothly.
  recorder.start(4_000);
  return {
    recorder,
    pause: () => { if (recorder.state === "recording") recorder.pause(); },
    resume: () => { if (recorder.state === "paused") recorder.resume(); },
    stop: () => {
      if (recorder.state !== "inactive") recorder.stop();
      return stopped;
    },
  };
}

// ---- Resumable upload (tus) ------------------------------------------------------------

/** Cloudflare needs chunks of at least 5 MiB in multiples of 256 KiB (the last one may be smaller). */
const CHUNK = 8 * 1024 * 1024;

async function serverOffset(url: string, fallback: number): Promise<number> {
  try {
    const response = await fetch(url, { method: "HEAD", headers: { "Tus-Resumable": "1.0.0" } });
    const header = response.headers.get("Upload-Offset");
    const value = header === null ? NaN : Number(header);
    return Number.isFinite(value) && value >= 0 ? value : fallback;
  } catch {
    return fallback;
  }
}

/** Sends a file to a one-time Cloudflare tus URL in 8 MiB chunks; resumes after network drops. */
export async function tusUpload(url: string, blob: Blob, onProgress: (fraction: number) => void, signal?: AbortSignal): Promise<void> {
  let offset = 0;
  let failures = 0;
  while (offset < blob.size) {
    if (signal?.aborted) throw new DOMException("Upload cancelled", "AbortError");
    const end = Math.min(offset + CHUNK, blob.size);
    try {
      const response = await fetch(url, {
        method: "PATCH",
        headers: { "Tus-Resumable": "1.0.0", "Upload-Offset": String(offset), "Content-Type": "application/offset+octet-stream" },
        body: blob.slice(offset, end),
        signal,
      });
      if (response.status === 409) { offset = await serverOffset(url, offset); continue; }
      if (!response.ok) throw new Error(`Cloudflare answered ${response.status}`);
      const header = response.headers.get("Upload-Offset");
      const next = header === null ? NaN : Number(header);
      offset = Number.isFinite(next) && next > offset ? next : end;
      failures = 0;
      onProgress(offset / blob.size);
    } catch (error) {
      if (signal?.aborted) throw error;
      failures += 1;
      if (failures > 6) throw error;
      await new Promise((resolve) => setTimeout(resolve, Math.min(30_000, 1_000 * 2 ** failures)));
      offset = await serverOffset(url, offset);
    }
  }
  onProgress(1);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(0, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(bytes < 100 * 1024 ** 2 ? 1 : 0)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export function clock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}
