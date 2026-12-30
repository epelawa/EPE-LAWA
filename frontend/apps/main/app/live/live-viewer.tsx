"use client";

import Link from "../../components/site-link";
import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "../../lib/supabase.client";
import { LIVE_COLUMNS, toBroadcast, type LiveBroadcast, type TickerLine } from "../../lib/live-news-shared";
import styles from "./live.module.css";
import LiveVideoFrame from "../../components/live-video-frame";
import WhepPlayer from "../../components/whep-player";

const LIKER_KEY = "epelawa-live-liker";
const LIKED_KEY = "epelawa-live-liked";

function likerId(): string {
  try {
    const known = localStorage.getItem(LIKER_KEY);
    if (known && known.length >= 8) return known;
    const fresh = crypto.randomUUID();
    localStorage.setItem(LIKER_KEY, fresh);
    return fresh;
  } catch {
    return crypto.randomUUID();
  }
}

function minutesOnAir(startedAt: string | null, now: number): string {
  if (!startedAt) return "";
  const minutes = Math.max(0, Math.floor((now - Date.parse(startedAt)) / 60_000));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/**
 * Live News viewer. Status, likes and ticker changes arrive over the public
 * Realtime topic "live-news" (pushed by database triggers) — never polled.
 * Frugal with Cloudflare minutes: the player loads only when the visitor
 * presses Watch, unloads while staff have paused, and unloads immediately in a
 * background tab.
 */
export default function LiveViewer({ initial, ticker: initialTicker, unavailable }: { initial: LiveBroadcast | null; ticker: TickerLine[]; unavailable: boolean }) {
  const [broadcast, setBroadcast] = useState(initial);
  const [ticker, setTicker] = useState(initialTicker);
  const [watchingId, setWatchingId] = useState<string | null>(null);
  const setWatching = (value: boolean) => setWatchingId(value ? broadcast?.id ?? null : null);
  const [liked, setLiked] = useState(false);
  const [burst, setBurst] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [note, setNote] = useState<string | null>(null);
  const supabase = useRef<ReturnType<typeof createClient> | null>(null);

  const db = useCallback(() => {
    supabase.current ??= createClient();
    return supabase.current;
  }, []);

  // Reads can overlap (subscribe + status events); only the newest one may update the page.
  const readSeq = useRef(0);
  const tickerSeq = useRef(0);

  const refetch = useCallback(async () => {
    const seq = ++readSeq.current;
    const { data, error } = await db().from("live_broadcasts").select(LIVE_COLUMNS).in("status", ["live", "paused"]).order("started_at", { ascending: false }).limit(1).maybeSingle();
    if (seq !== readSeq.current) return;
    // A failed read is not an ended broadcast: keep what we showed and say so.
    if (error) { setNote("Connection trouble. We will update this page as soon as we reconnect."); return; }
    setNote((current) => (current?.startsWith("Connection trouble") ? null : current));
    const next = data ? toBroadcast(data as Parameters<typeof toBroadcast>[0]) : null;
    setBroadcast((current) => {
      if (!next && current) return { ...current, status: "ended" };
      return next;
    });
  }, [db]);

  const refetchTicker = useCallback(async () => {
    const seq = ++tickerSeq.current;
    const { data } = await db().from("news_ticker").select("id,text,url,tone").eq("active", true).or(`expires_at.is.null,expires_at.gt."${new Date().toISOString()}"`).order("created_at", { ascending: false }).limit(8);
    if (data && seq === tickerSeq.current) setTicker(data as TickerLine[]);
  }, [db]);

  // Realtime: one channel for the page.
  useEffect(() => {
    const client = db();
    const channel = client.channel("live-news")
      .on("broadcast", { event: "status" }, () => { void refetch(); })
      .on("broadcast", { event: "likes" }, ({ payload }) => {
        const p = payload as { id?: string; likes?: number };
        if (typeof p.likes === "number") setBroadcast((current) => (current && current.id === p.id ? { ...current, likes: p.likes as number } : current));
      })
      .on("broadcast", { event: "ticker" }, () => { void refetchTicker(); })
      .subscribe((state) => {
        // Public broadcast topics have no replay: reconcile on every (re)subscribe
        // so a change made before the socket was ready is never missed.
        if (state === "SUBSCRIBED") { void refetch(); void refetchTicker(); }
      });
    return () => { void client.removeChannel(channel); };
  }, [db, refetch, refetchTicker]);

  useEffect(() => { if (broadcast?.status !== "live") setWatchingId(null); }, [broadcast?.id, broadcast?.status]);

  // Clock for the "on air for" label and the automatic cut-off; once a minute is enough.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    try { setLiked(Boolean(broadcast && localStorage.getItem(LIKED_KEY) === broadcast.id)); } catch { setLiked(false); }
  }, [broadcast?.id]);

  // A Watch tap authorizes this broadcast only; hiding the tab requires a fresh tap.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        setWatchingId(null);
        setNote("We stopped the video while this tab was hidden to save data and viewing minutes. Press Watch to continue.");
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const overdue = broadcast?.startedAt && now - Date.parse(broadcast.startedAt) > broadcast.maxMinutes * 60_000;
  const status = broadcast ? (overdue ? "ended" : broadcast.status) : null;
  const playing = watchingId === broadcast?.id && status === "live" && Boolean(broadcast?.whep || broadcast?.iframe);

  async function like() {
    if (!broadcast || liked) return;
    setLiked(true);
    setBurst((n) => n + 1);
    setBroadcast((current) => (current ? { ...current, likes: current.likes + 1 } : current));
    try { localStorage.setItem(LIKED_KEY, broadcast.id); } catch { /* private mode */ }
    const { data, error } = await db().rpc("live_like", { p_broadcast_id: broadcast.id, p_liker: likerId() });
    if (!error && typeof data === "number") setBroadcast((current) => (current ? { ...current, likes: data } : current));
  }

  async function share() {
    const url = `${window.location.origin}/live`;
    const title = broadcast ? `Live on EPE LAWA: ${broadcast.title}` : "EPE LAWA Live";
    try {
      if (navigator.share) await navigator.share({ title, url });
      else { await navigator.clipboard.writeText(url); setNote("Link copied. Paste it anywhere to invite people."); }
    } catch { /* cancelled */ }
  }

  return (
    <>
      <header className={styles.head}>
        <p className={styles.kicker}>{status === "live" ? <><span className={styles.dot} aria-hidden="true" /> On air now</> : "EPE LAWA Live"}</p>
        <h1>{broadcast && status !== "ended" ? broadcast.title : "Live News"}</h1>
        {broadcast?.summary && status !== "ended" ? <p className={styles.lede}>{broadcast.summary}</p> : null}
      </header>

      <LiveVideoFrame className={styles.stage} enabled={playing}>
        {playing && broadcast?.whep ? (
          // Camera broadcast: WebRTC playback (Cloudflare makes no HLS for these, so the Stream Player would wait forever).
          <WhepPlayer className={styles.frame} url={broadcast.whep} title={broadcast.title} />
        ) : playing && broadcast?.iframe ? (
          <iframe
            className={styles.frame}
            src={`${broadcast.iframe}?autoplay=true&letterboxColor=transparent`}
            title={broadcast.title}
            allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
          />
        ) : (
          <div className={styles.poster}>
            {status === "live" ? (
              <>
                <span className={styles.badge}><span className={styles.dot} aria-hidden="true" /> LIVE</span>
                <button type="button" className={styles.play} onClick={() => { setWatching(true); setNote(null); }}>▶ Watch live</button>
                <p className={styles.small}>The video starts only when you press Watch, so it never uses your data in the background.</p>
              </>
            ) : status === "paused" ? (
              <>
                <span className={`${styles.badge} ${styles.badgePaused}`}>PAUSED</span>
                <p className={styles.posterTitle}>We&apos;ll be right back</p>
                <p className={styles.small}>When the broadcast resumes, press Watch to continue.</p>
              </>
            ) : status === "ended" ? (
              <>
                <p className={styles.posterTitle}>This broadcast has ended</p>
                <p className={styles.small}>Thanks for watching. Turn on news alerts to hear when we go live again.</p>
              </>
            ) : (
              <>
                <p className={styles.posterTitle}>{unavailable ? "Live News is unreachable right now" : "We're not live right now"}</p>
                <p className={styles.small}>
                  {unavailable ? "Check your connection and reload the page." : "When the newsroom goes live from Epe, the Watch button appears here. No need to refresh."}
                </p>
                <div className={styles.links}><Link href="/news">Read the latest news</Link><Link href="/radio">Listen to the radio</Link></div>
              </>
            )}
          </div>
        )}
      </LiveVideoFrame>

      {broadcast && status !== "ended" ? (
        <div className={styles.engage}>
          <button type="button" className={`${styles.like} ${liked ? styles.liked : ""}`} onClick={() => void like()} aria-pressed={liked} disabled={liked}>
            <span aria-hidden="true">{liked ? "♥" : "♡"}</span> {liked ? "Liked" : "Like"} · {broadcast.likes.toLocaleString("en-NG")}
            {burst ? <span key={burst} className={styles.burst} aria-hidden="true">♥</span> : null}
          </button>
          {playing ? <button type="button" className={styles.action} onClick={() => setWatchingId(null)}>Stop video</button> : null}
          <button type="button" className={styles.action} onClick={() => void share()}>Share</button>
          {broadcast.startedAt ? <span className={styles.meta}>On air for {minutesOnAir(broadcast.startedAt, now)}</span> : null}
        </div>
      ) : null}
      {note ? <p className={styles.note} role="status">{note}</p> : null}

      <section className={styles.tickerBox} aria-labelledby="live-ticker-title">
        <h2 id="live-ticker-title">Headlines</h2>
        {ticker.length ? (
          <ul>
            {ticker.map((line) => (
              <li key={line.id}>
                <span className={styles[`tone_${line.tone}`] ?? styles.tone_breaking}>{line.tone}</span>
                {line.url ? <Link href={line.url}>{line.text}</Link> : <span>{line.text}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.small}>No breaking headlines right now. When the newsroom posts one, it appears here and in the strip at the top of every page.</p>
        )}
      </section>
    </>
  );
}
