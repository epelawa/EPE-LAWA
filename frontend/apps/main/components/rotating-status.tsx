"use client";

import { useEffect, useState } from "react";

/** What the map assistant is doing while an answer is on its way (same wording as the app). */
export const MAP_AI_STATUSES = [
  "Looking at the map…",
  "Checking places nearby…",
  "Reading local listings…",
  "Working out the best way there…",
  "Double-checking the details…",
  "Putting your answer together…",
] as const;

/** What the admin assistant is doing while it works on a request. */
export const ADMIN_AI_STATUSES = [
  "Reading your request…",
  "Checking the latest records…",
  "Looking at what changed…",
  "Planning the steps…",
  "Writing the reply…",
] as const;

const ROTATE_MS = 2400;
const FADE_MS = 220;

/**
 * Status text that rotates and fades instead of a fixed "thinking" line. A real
 * step from the server shows as soon as it arrives; when nothing new comes for
 * a while the friendly phrases keep rotating so the wait never looks stuck.
 * With reduced motion the text changes without the fade (the global
 * prefers-reduced-motion rule shortens the transition).
 */
export function RotatingStatus({ live, phrases = MAP_AI_STATUSES, className }: { live?: string | null; phrases?: readonly string[]; className?: string }) {
  const [index, setIndex] = useState(0);
  const [showLive, setShowLive] = useState(Boolean(live));
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    if (live) setShowLive(true);
  }, [live]);

  useEffect(() => {
    let fade: ReturnType<typeof setTimeout> | undefined;
    const timer = setInterval(() => {
      setVisible(false);
      fade = setTimeout(() => {
        setShowLive(false);
        setIndex((value) => (value + 1) % phrases.length);
        setVisible(true);
      }, FADE_MS);
    }, ROTATE_MS);
    return () => { clearInterval(timer); if (fade) clearTimeout(fade); };
  }, [live, phrases]);

  const text = showLive && live ? live : phrases[index % phrases.length];
  return (
    <span className={className} aria-live="polite" style={{ opacity: visible ? 1 : 0, transition: `opacity ${FADE_MS}ms ease-out` }}>
      {text}
    </span>
  );
}
