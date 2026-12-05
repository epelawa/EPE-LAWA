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
export async function whepPlay(url: string, onTrack: (stream: MediaStream) => void): Promise<WhepSession> {
  const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }], bundlePolicy: "max-bundle" });
  pc.addTransceiver("video", { direction: "recvonly" });
  pc.addTransceiver("audio", { direction: "recvonly" });
  const stream = new MediaStream();
  pc.addEventListener("track", (event) => {
    if (!stream.getTracks().includes(event.track)) stream.addTrack(event.track);
    onTrack(stream);
  });
  try {
    await pc.setLocalDescription(await pc.createOffer());
    await iceGathered(pc, 2_000);
    const response = await fetch(url, { method: "POST", headers: { "content-type": "application/sdp" }, body: pc.localDescription?.sdp ?? "", signal: AbortSignal.timeout(12_000) });
    if (response.status !== 201 && response.status !== 200) throw isNotStartedYet(response.status) ? new WhepNotStarted(response.status) : new Error(`whep_${response.status}`);
    const location = response.headers.get("location");
    const resource = location ? new URL(location, url).href : null;
    await pc.setRemoteDescription({ type: "answer", sdp: await response.text() });
    return {
      pc,
      close: () => {
        pc.close();
        if (resource) void fetch(resource, { method: "DELETE", keepalive: true }).catch(() => undefined);
      },
    };
  } catch (error) {
    pc.close();
    throw error;
  }
}
