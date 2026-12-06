"use client";

import Link from "./site-link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { activeTickerLines, nextTickerExpiry, type LiveSnapshot } from "../lib/live-news-shared";
import styles from "./live-news-bar.module.css";

const REFRESH_GAP_MS = 60_000;
/** Event-driven refreshes share a 10 s edge-cache bucket, so a crowd of open pages still costs ~one DB read. */
const BUCKET_MS = 10_000;
/**
 * Resync while the page stays open and visible. Realtime is best effort (a sleeping
 * phone or a proxy can drop the socket without telling us), and an idle bar opens no
 * socket at all, so a light re-read of the edge-cached snapshot catches anything missed.
 */
const RESYNC_MS = 3 * 60_000;

/**
 * Site-wide TV-style strip: a red LIVE badge when a broadcast is on air and the
 * staff breaking-ticker lines scrolling beside it. Hidden when there is nothing
 * to say. It reads the edge-cached /api/live/now once per page view and again
 * when the tab comes back into view (at most once a minute) — no polling.
 * While it is showing something it listens on the Realtime topic "live-news",
 * so End / Pause / ticker edits reach open pages; idle pages open no socket.
 * The LIVE badge also drops itself at the broadcast's automatic cut-off.
 */
export default function LiveNewsBar() {
  const pathname = usePathname();
  const [snapshot, setSnapshot] = useState<LiveSnapshot | null>(null);
  const [expired, setExpired] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const last = useRef(0);
  const issued = useRef(0);
  const loadRef = useRef<(fresh: boolean) => Promise<void>>(async () => {});

  useEffect(() => {
    let alive = true;
    const load = async (fresh = false) => {
      if (!fresh && Date.now() - last.current < REFRESH_GAP_MS) return;
      last.current = Date.now();
      const seq = ++issued.current;
      try {
        const response = await fetch(fresh ? `/api/live/now?b=${Math.floor(Date.now() / BUCKET_MS)}` : "/api/live/now");
        if (!response.ok) return;
        const data = (await response.json()) as LiveSnapshot;
        // Responses can arrive out of order; a newer request always wins.
        if (alive && seq === issued.current && data?.state === "ok") setSnapshot(data);
      } catch {
        // offline or blocked: keep whatever we showed last
      }
    };
    loadRef.current = load;
    void load();
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    const resync = window.setInterval(() => {
      if (document.visibilityState === "visible") void load(true);
    }, RESYNC_MS);
    return () => {
      alive = false;
      window.clearInterval(resync);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // Drop each headline at its expiry time (one timer for the next one, not a poll).
  const expiryKey = snapshot?.ticker.map((line) => line.expiresAt ?? "").join("|") ?? "";
  const tickerLines = snapshot?.ticker;
  useEffect(() => {
    // Measured from the last `now`, so a line that expired in the meantime goes at once.
    const next = nextTickerExpiry(tickerLines ?? [], now);
    if (next === null) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(Math.max(0, next - Date.now()) + 250, 2_147_000_000));
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- expiryKey stands for the lines
  }, [expiryKey, now]);
  const lines = activeTickerLines(snapshot?.ticker ?? [], now);

  const showing = Boolean(snapshot && (snapshot.broadcast || lines.length));

  // Realtime only while something is on screen (status / ticker / end events).
  useEffect(() => {
    if (!showing) return;
    let cancelled = false;
    let cleanup: (() => void) | null = null;
    void import("../lib/supabase.client").then(({ createClient }) => {
      if (cancelled) return;
      const client = createClient();
      const refresh = () => { void loadRef.current(true); };
      const channel = client.channel("live-news")
        .on("broadcast", { event: "status" }, refresh)
        .on("broadcast", { event: "ticker" }, refresh)
        .subscribe((state) => {
          // Public topics have no replay: reconcile on every (re)subscribe so a change made
          // while the socket was connecting is never missed (served from the 10 s edge bucket).
          if (state === "SUBSCRIBED") refresh();
        });
      cleanup = () => { void client.removeChannel(channel); };
    }).catch(() => undefined);
    return () => { cancelled = true; cleanup?.(); };
  }, [showing]);

  // Drop the LIVE badge at the automatic cut-off (one timer, not a poll).
  const cutoffAt = snapshot?.broadcast?.startedAt ? Date.parse(snapshot.broadcast.startedAt) + snapshot.broadcast.maxMinutes * 60_000 : NaN;
  const broadcastId = snapshot?.broadcast?.id ?? null;
  useEffect(() => {
    if (!broadcastId || !Number.isFinite(cutoffAt)) return;
    const wait = cutoffAt - Date.now();
    if (wait <= 0) { setExpired(broadcastId); return; }
    const timer = window.setTimeout(() => setExpired(broadcastId), Math.min(wait, 2_147_000_000));
    return () => window.clearTimeout(timer);
  }, [broadcastId, cutoffAt]);

  if (!snapshot || pathname?.startsWith("/admin")) return null;
  const live = snapshot.broadcast && snapshot.broadcast.id !== expired && pathname !== "/live" ? snapshot.broadcast : null;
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
