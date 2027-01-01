"use client";

import { useEffect, useState, type RefObject } from "react";

/** Fullscreen never remounts the player/map, so a running broadcast stays connected. */
export function FullscreenButton({ target, video, className }: {
  target: RefObject<HTMLElement | null>;
  video?: RefObject<HTMLVideoElement | null>;
  className?: string;
}) {
  const [active, setActive] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const update = () => setActive(Boolean(target.current && document.fullscreenElement === target.current));
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, [target]);

  async function toggle() {
    setError("");
    try {
      if (document.fullscreenElement === target.current && document.fullscreenElement) await document.exitFullscreen();
      else if (target.current?.requestFullscreen) await target.current.requestFullscreen();
      else {
        // iPhone Safari can fullscreen video even without the element Fullscreen API.
        const native = video?.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
        if (native?.webkitEnterFullscreen) native.webkitEnterFullscreen();
        else setError("Fullscreen is not available in this browser.");
      }
    } catch { setError("Fullscreen could not open. You can continue in this view."); }
  }

  return <>
    <button type="button" className={className} onClick={() => void toggle()} aria-pressed={active} title={active ? "Exit fullscreen" : "Enter fullscreen"} aria-label={active ? "Exit fullscreen" : "Enter fullscreen"}>
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d={active ? "M9 3v6H3m12-6v6h6M3 15h6v6m12-6h-6v6" : "M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"} /></svg>
    </button>
    {error ? <span role="status" style={{ position: "absolute", bottom: 64, left: 12, right: 12, zIndex: 10, padding: 10, background: "#17264A", color: "#fff", borderRadius: 8 }}>{error}</span> : null}
  </>;
}
