"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import styles from "./live-video-frame.module.css";

type Layout = "portrait" | "landscape";
type OrientationAPI = { lock?: (value: Layout) => Promise<void>; unlock?: () => void };
type FrameIconName = "portrait" | "landscape" | "rotate" | "exit" | "close";

function FrameIcon({ name }: { name: FrameIconName }) {
  return (
    <svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      {name === "portrait" ? <rect x="7" y="3" width="10" height="18" rx="2" /> : null}
      {name === "landscape" ? <rect x="3" y="7" width="18" height="10" rx="2" /> : null}
      {name === "rotate" ? <><path d="M20 7v5h-5M4 17v-5h5" /><path d="M6.1 8a7 7 0 0 1 11.8-1L20 12M4 12l2.1 5a7 7 0 0 0 11.8-1" /></> : null}
      {name === "exit" ? <path d="M9 3v6H3m12-6v6h6M3 15h6v6m12-6h-6v6" /> : null}
      {name === "close" ? <path d="m6 6 12 12M18 6 6 18" /> : null}
    </svg>
  );
}

function FrameButton({ label, text = label, icon, onClick, pressed }: {
  label: string;
  text?: string;
  icon: FrameIconName;
  onClick: () => void;
  pressed?: boolean;
}) {
  return (
    <button type="button" onClick={onClick} aria-label={label} aria-pressed={pressed} title={label}>
      <FrameIcon name={icon} />
      <span className={styles.srOnly}>{text}</span>
    </button>
  );
}

/** Shared by the staff monitor and visitor player. Layout/rotation never remount media. */
export default function LiveVideoFrame({ children, className = "", enabled = true, fullscreenControls }: {
  children: ReactNode;
  className?: string;
  enabled?: boolean;
  fullscreenControls?: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [layout, setLayout] = useState<Layout>("landscape");
  const [rotation, setRotation] = useState(0);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [note, setNote] = useState("");
  const locked = useRef(false);
  const operation = useRef(0);

  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const measure = () => { const rect = node.getBoundingClientRect(); setSize({ width: rect.width, height: rect.height }); };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(node);
    window.addEventListener("resize", measure);
    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); };
  }, []);

  useEffect(() => {
    const release = () => {
      if (locked.current) { try { (screen.orientation as unknown as OrientationAPI)?.unlock?.(); } catch {} locked.current = false; }
    };
    const changed = () => {
      const active = document.fullscreenElement === root.current;
      setFullscreen(active);
      if (!active) { operation.current++; release(); }
    };
    document.addEventListener("fullscreenchange", changed);
    return () => { operation.current++; document.removeEventListener("fullscreenchange", changed); release(); };
  }, []);

  async function enter(mode: Layout) {
    const ticket = ++operation.current;
    setLayout(mode); setRotation(0); setNote("");
    try {
      const node = root.current;
      if (!node) return;
      if (!node.requestFullscreen) {
        const video = node.querySelector("video") as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
        if (video?.webkitEnterFullscreen) { video.webkitEnterFullscreen(); setNote("Use your device rotation for portrait or landscape in the native player."); }
        else setNote("Fullscreen is unavailable in this browser. Rotate still works in this view.");
        return;
      }
      if (document.fullscreenElement !== node) await node.requestFullscreen();
      if (ticket !== operation.current || document.fullscreenElement !== node) return;
      const orientation = screen.orientation as unknown as OrientationAPI;
      if (!orientation?.lock) { setNote("Rotate your device manually to change screen orientation."); return; }
      try {
        await orientation.lock(mode);
        locked.current = true;
        if (ticket !== operation.current || document.fullscreenElement !== node) { orientation.unlock?.(); locked.current = false; }
      } catch { setNote("This browser cannot lock orientation. Rotate your device manually; video layout is set."); }
    } catch { setNote("Fullscreen could not open. You can still rotate the video here."); }
  }

  async function exit() {
    try { if (document.fullscreenElement === root.current) await document.exitFullscreen(); }
    catch { setNote("Use your browser’s fullscreen exit control or Escape."); }
  }

  const quarter = rotation % 180 !== 0;
  const availableWidth = quarter ? size.height : size.width;
  const availableHeight = quarter ? size.width : size.height;
  const aspect = layout === "portrait" ? 9 / 16 : 16 / 9;
  const width = Math.min(availableWidth, availableHeight * aspect);
  const height = width / aspect;
  return <div ref={root} className={`${className} ${styles.root}`} data-fullscreen={fullscreen}>
    <div className={styles.media} style={{ width: width || "100%", height: height || "100%", transform: `translate(-50%, -50%) rotate(${rotation}deg)` }} data-rotation={rotation} data-layout={layout}>{children}</div>
    {enabled ? <>
      <div className={styles.controls} role="group" aria-label="Video display controls">
        <FrameButton label="Enter portrait fullscreen" text="Portrait fullscreen" icon="portrait" pressed={fullscreen && layout === "portrait"} onClick={() => void enter("portrait")} />
        <FrameButton label="Enter landscape fullscreen" text="Landscape fullscreen" icon="landscape" pressed={fullscreen && layout === "landscape"} onClick={() => void enter("landscape")} />
        <FrameButton label="Rotate video 90 degrees" text="Rotate" icon="rotate" onClick={() => setRotation((value) => (value + 90) % 360)} />
        {fullscreen ? <FrameButton label="Exit fullscreen" icon="exit" onClick={() => void exit()} /> : null}
      </div>
      {fullscreen && fullscreenControls ? <div className={styles.fullscreenControls}>{fullscreenControls}</div> : null}
    </> : null}
    {note ? <p className={styles.note} role="status">{note}<button type="button" className={styles.noteClose} onClick={() => setNote("")} aria-label="Dismiss display message" title="Dismiss display message"><FrameIcon name="close" /><span className={styles.srOnly}>Dismiss display message</span></button></p> : null}
  </div>;
}
