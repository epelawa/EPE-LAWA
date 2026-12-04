"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { LiveSnapshot } from "../lib/live-news-shared";
import styles from "./live-news-bar.module.css";

const REFRESH_GAP_MS = 60_000;

/**
 * Site-wide TV-style strip: a red LIVE badge when a broadcast is on air and the
 * staff breaking-ticker lines scrolling beside it. Hidden when there is nothing
 * to say. It reads the edge-cached /api/live/now once per page view and again
 * only when the tab comes back into view (at most once a minute) — no polling.
 */
export default function LiveNewsBar() {
  const pathname = usePathname();
  const [snapshot, setSnapshot] = useState<LiveSnapshot | null>(null);
  const last = useRef(0);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (Date.now() - last.current < REFRESH_GAP_MS) return;
      last.current = Date.now();
      try {
        const response = await fetch("/api/live/now");
        if (!response.ok) return;
        const data = (await response.json()) as LiveSnapshot;
        if (alive && data?.state === "ok") setSnapshot(data);
      } catch {
        // offline or blocked: keep whatever we showed last
      }
    };
    void load();
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  if (!snapshot || pathname?.startsWith("/admin")) return null;
  const live = snapshot.broadcast && pathname !== "/live" ? snapshot.broadcast : null;
  const lines = snapshot.ticker;
  if (!live && !lines.length) return null;
  const label = lines[0]?.tone === "update" ? "Update" : lines[0]?.tone === "live" ? "Live" : "Breaking";

  return (
    <div className={styles.bar} role="region" aria-label="Breaking news">
      {live ? (
        <Link href="/live" className={styles.live} prefetch={false}>
          <span className={live.status === "live" ? styles.dot : styles.dotPaused} aria-hidden="true" />
          {live.status === "live" ? "LIVE" : "PAUSED"}
          <span className={styles.liveTitle}>{live.title}</span>
          <span className={styles.watch}>Watch</span>
        </Link>
      ) : null}
      {lines.length ? (
        <>
          <span className={styles.label}>{label}</span>
          <div className={styles.viewport}>
            <ul className={styles.track} style={{ animationDuration: `${Math.max(18, lines.reduce((n, l) => n + l.text.length, 0) / 6)}s` }}>
              {[...lines, ...lines].map((line, index) => (
                <li key={`${line.id}-${index}`} aria-hidden={index >= lines.length ? true : undefined}>
                  {line.url ? <Link href={line.url} prefetch={false} tabIndex={index >= lines.length ? -1 : undefined}>{line.text}</Link> : line.text}
                </li>
              ))}
            </ul>
          </div>
        </>
      ) : null}
    </div>
  );
}
