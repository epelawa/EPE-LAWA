/**
 * WHEP playback for camera (WebRTC) broadcasts.
 *
 * Cloudflare does not make HLS for broadcasts that arrive over WebRTC (WHIP), so
 * the HLS-based Stream Player shows "Stream has not started yet" for them. They
 * must be played over WHEP: one HTTP POST with an SDP offer to the live input's
 * `/webRTC/play` URL, then the browser's own WebRTC plays the video. No library.
 */

const IFRAME = /^https:\/\/(customer-[a-z0-9]+\.cloudflarestream\.com)\/([0-9a-f]{32})\/iframe$/;

/** The live input's WHEP URL, derived from its Stream Player iframe URL (same host and input id). */
export function whepUrlFromIframe(iframe: string | null | undefined): string | null {
  const match = typeof iframe === "string" ? IFRAME.exec(iframe) : null;
  return match ? `https://${match[1]}/${match[2]}/webRTC/play` : null;
}

export type WhepState = "connecting" | "waiting" | "playing" | "failed";

export type WhepSession = { pc: RTCPeerConnection; close: () => void };

/** 404/409/412/425/503: the broadcaster is not sending yet (or just dropped) — try again shortly. */
export function isNotStartedYet(status: number): boolean {
  return status === 404 || status === 409 || status === 412 || status === 425 || status === 503;
}

function iceGathered(pc: RTCPeerConnection, timeoutMs: number): Promise<void> {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => { pc.removeEventListener("icegatheringstatechange", check); clearTimeout(timer); resolve(); };
    const check = () => { if (pc.iceGatheringState === "complete") done(); };
    const timer = setTimeout(done, timeoutMs);
    pc.addEventListener("icegatheringstatechange", check);
  });
}

export class WhepNotStarted extends Error {
  constructor(readonly status: number) {
    super(`whep_not_started:${status}`);
  }
}

/** Opens one WHEP session; the returned stream gets the broadcast's tracks as they arrive. */
export async function whepPlay(url: string, onTrack: (stream: MediaStream) => void, signal?: AbortSignal): Promise<WhepSession> {
  signal?.throwIfAborted();
  const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }], bundlePolicy: "max-bundle" });
  let resource: string | null = null;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true; pc.close();
    signal?.removeEventListener("abort", close);
    if (resource) void fetch(resource, { method: "DELETE", keepalive: true }).catch(() => undefined);
  };
  signal?.addEventListener("abort", close, { once: true });
  pc.addTransceiver("video", { direction: "recvonly" });
  pc.addTransceiver("audio", { direction: "recvonly" });
  const stream = new MediaStream();
  pc.addEventListener("track", (event) => {
    if (closed) return;
    if (!stream.getTracks().includes(event.track)) stream.addTrack(event.track);
    onTrack(stream);
  });
  try {
    await pc.setLocalDescription(await pc.createOffer());
    await iceGathered(pc, 2_000);
    signal?.throwIfAborted();
    const deadline = AbortSignal.timeout(12_000);
    const response = await fetch(url, { method: "POST", headers: { "content-type": "application/sdp" }, body: pc.localDescription?.sdp ?? "", signal: signal ? AbortSignal.any([signal, deadline]) : deadline });
    if (response.status !== 201 && response.status !== 200) throw isNotStartedYet(response.status) ? new WhepNotStarted(response.status) : new Error(`whep_${response.status}`);
    const location = response.headers.get("location");
    resource = location ? new URL(location, url).href : null;
    if (resource && new URL(resource).origin !== new URL(url).origin) resource = null;
    signal?.throwIfAborted();
    await pc.setRemoteDescription({ type: "answer", sdp: await response.text() });
    signal?.throwIfAborted();
    return { pc, close };
  } catch (error) {
    close();
    throw error;
  }
}
