"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { WhepNotStarted, whepPlay, type WhepSession, type WhepState } from "../lib/whep";

const RETRY_MS = 4_000;
/** About 1 minute of "not started yet" before the player stops trying (no endless polling). */
const MAX_WAITS = 15;

const fill: CSSProperties = { position: "absolute", inset: 0, width: "100%", height: "100%" };
const overlay: CSSProperties = {
  ...fill, display: "grid", placeItems: "center", alignContent: "center", gap: 10, padding: 16, textAlign: "center",
  color: "#fff", background: "rgba(8, 14, 32, 0.72)", font: "600 15px/1.4 system-ui, sans-serif",
};
const button: CSSProperties = {
  border: 0, borderRadius: 999, padding: "10px 18px", font: "700 14px/1 system-ui, sans-serif",
  background: "#fff", color: "#0b1530", cursor: "pointer",
};

/**
 * Plays a camera (WebRTC) broadcast over WHEP using the low-latency transport. Starts muted
 * (browsers only autoplay muted video) with a "Tap for sound" button. While the
 * broadcaster is not sending yet it waits and retries by itself; unmounting ends
 * the session at once, so nothing downloads in the background.
 */
export default function WhepPlayer({ url, title, muted: startMuted = true, style, className }: {
  url: string;
  title: string;
  muted?: boolean;
  style?: CSSProperties;
  className?: string;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<WhepState>("connecting");
  const [muted, setMuted] = useState(startMuted);
  const [paused, setPaused] = useState(false);
  const [visible, setVisible] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const change = () => { const shown = document.visibilityState === "visible"; setVisible(shown); if (!shown) setPaused(true); };
    change(); document.addEventListener("visibilitychange", change);
    return () => document.removeEventListener("visibilitychange", change);
  }, []);

  useEffect(() => {
    if (paused || !visible || document.visibilityState !== "visible") return;
    const controller = new AbortController();
    let session: WhepSession | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;
    let waits = 0;

    const retry = (delay: number) => {
      if (stopped) return;
      timer = setTimeout(() => void open(), delay);
    };

    const open = async () => {
      if (stopped) return;
      try {
        const fresh = await whepPlay(url, (stream) => {
          if (stopped) return;
          if (video.current && video.current.srcObject !== stream) video.current.srcObject = stream;
          void video.current?.play().catch(() => undefined);
        }, controller.signal);
        if (stopped) { fresh.close(); return; }
        session = fresh;
        fresh.pc.addEventListener("connectionstatechange", () => {
          if (stopped || session !== fresh) return;
          const now = fresh.pc.connectionState;
          if (now === "connected") { waits = 0; setState("playing"); }
          if (now === "failed" || now === "closed") {
            // The broadcaster dropped or paused the connection: reconnect quietly.
            session = null;
            fresh.close();
            setState("waiting");
            retry(RETRY_MS);
          }
        });
        setState(fresh.pc.connectionState === "connected" ? "playing" : "connecting");
      } catch (error) {
        if (stopped) return;
        waits += 1;
        if (waits > MAX_WAITS) { setState("failed"); return; }
        setState(error instanceof WhepNotStarted ? "waiting" : waits > 3 ? "failed" : "connecting");
        if (!(error instanceof WhepNotStarted) && waits > 3) return;
        retry(RETRY_MS);
      }
    };

    setState("connecting");
    void open();
    return () => {
      stopped = true;
      controller.abort();
      if (timer) clearTimeout(timer);
      session?.close();
      if (video.current) video.current.srcObject = null;
    };
  }, [url, attempt, paused, visible]);

  useEffect(() => {
    if (video.current) video.current.muted = muted;
  }, [muted]);

  return (
    // A className may position the player (e.g. absolute fill); otherwise it is its own positioning box.
    <div className={className} style={{ ...(className ? {} : { position: "relative" as const }), background: "#0b1530", overflow: "hidden", ...style }}>
      <video ref={video} title={title} style={{ ...fill, objectFit: "contain" }} autoPlay playsInline muted={muted} controls={state === "playing"} onPause={() => { if (state === "playing") setPaused(true); }} />
      {paused ? <div style={overlay} role="status"><span>Playback stopped. No live video is being received.</span><button type="button" style={button} onClick={() => { setPaused(false); setAttempt((n) => n + 1); }}>Resume live video</button></div> : state !== "playing" ? (
        <div style={overlay} role="status" aria-live="polite">
          {state === "connecting" ? <span>Connecting to the live video…</span> : null}
          {state === "waiting" ? <span>The broadcast is about to start. Stay on this page — the video appears by itself.</span> : null}
          {state === "failed" ? (
            <>
              <span>The live video could not load. Check your connection.</span>
              <button type="button" style={button} onClick={() => setAttempt((n) => n + 1)}>Try again</button>
            </>
          ) : null}
        </div>
      ) : muted ? (
        <button type="button" style={{ ...button, position: "absolute", left: 12, bottom: 56 }} onClick={() => setMuted(false)}>
          Tap for sound
        </button>
      ) : null}
    </div>
  );
}
