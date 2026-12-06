/**
 * Live News on the phone: the broadcast on air and the breaking ticker.
 *
 * Read once, then kept current by the public Realtime topic "live-news"
 * (database triggers push status, likes and ticker changes) — no polling.
 * The channel rides on the same Supabase socket as maintenance, so it costs
 * no extra connection. When the app returns to the foreground it reads once,
 * in case a change happened while the phone was asleep.
 */
import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { rows, run, supabase } from "../../lib/supabase";
import { readJson, writeJson } from "../../lib/storage";
import { activeTicker, cleanTicker, LIVE_COLUMNS, LIVE_QUERY_KEY, LIVE_TOPIC, nextTickerExpiry, toBroadcast, type LiveRow, type LiveSnapshot, type TickerLine } from "./core";

export * from "./core";

const LIKER_FILE = "live-liker.v1";
const LIKED_FILE = "live-liked.v1";

/**
 * Reads the broadcast and the ticker. A failed read is never turned into an
 * empty "nothing on air": if one half fails we keep what we last showed for
 * it, and if there is nothing to fall back on the query errors (retry UI).
 */
export async function fetchLiveSnapshot(previous?: LiveSnapshot): Promise<LiveSnapshot> {
  const db = supabase();
  const now = new Date().toISOString();
  const [live, ticker] = await Promise.allSettled([
    run<LiveRow>("live_broadcasts", db.from("live_broadcasts").select(LIVE_COLUMNS).in("status", ["live", "paused"]).order("started_at", { ascending: false }).limit(1).maybeSingle() as unknown as PromiseLike<{ data: LiveRow | null; error: null }>),
    rows<unknown>("news_ticker", db.from("news_ticker").select("id,text,url,tone,expires_at").eq("active", true).or(`expires_at.is.null,expires_at.gt."${now}"`).order("created_at", { ascending: false }).limit(8) as unknown as PromiseLike<{ data: unknown[] | null; error: null }>),
  ]);
  if (live.status === "rejected" && (ticker.status === "rejected" || !previous)) throw live.reason;
  if (ticker.status === "rejected" && !previous) throw ticker.reason;
  let broadcast = previous?.broadcast ?? null;
  if (live.status === "fulfilled") {
    const next = toBroadcast(live.value);
    broadcast = next && next.status !== "ended" ? next : null;
  }
  return { broadcast, ticker: ticker.status === "fulfilled" ? cleanTicker(ticker.value) : previous?.ticker ?? [] };
}

/**
 * One shared subscription to the "live-news" topic for the whole app.
 * supabase().channel(topic) hands every caller the same channel, so screens
 * must not each tear it down: consumers are reference-counted and only the
 * last one to unmount removes the channel.
 */
let subscribers = 0;
/** A snapshot read this recently needs no extra read when the channel connects. */
const FRESH_ON_CONNECT_MS = 15_000;
let teardown: (() => void) | null = null;

function retainLiveChannel(client: QueryClient): () => void {
  subscribers += 1;
  if (subscribers === 1) {
    let channel: ReturnType<ReturnType<typeof supabase>["channel"]> | null = null;
    let connectedOnce = false;
    const refresh = () => void client.invalidateQueries({ queryKey: LIVE_QUERY_KEY });
    try {
      channel = supabase()
        .channel(LIVE_TOPIC)
        .on("broadcast", { event: "status" }, refresh)
        .on("broadcast", { event: "ticker" }, refresh)
        .on("broadcast", { event: "likes" }, (message) => {
          const payload = message.payload as { id?: unknown; likes?: unknown } | undefined;
          if (typeof payload?.likes !== "number") return;
          const likes = payload.likes;
          client.setQueryData<LiveSnapshot>(LIVE_QUERY_KEY, (current) =>
            current?.broadcast && current.broadcast.id === payload.id ? { ...current, broadcast: { ...current.broadcast, likes } } : current,
          );
        })
        .subscribe((status) => {
          if (status !== "SUBSCRIBED") return;
          // Reconnect: events may have been missed. First connect: the cached snapshot may be
          // from an earlier visit (staleTime is Infinity), so reconcile unless it was just read.
          const updatedAt = client.getQueryState(LIVE_QUERY_KEY)?.dataUpdatedAt ?? 0;
          if (connectedOnce || Date.now() - updatedAt > FRESH_ON_CONNECT_MS) refresh();
          connectedOnce = true;
        });
    } catch {
      channel = null;
    }
    const appState = AppState.addEventListener("change", (status) => {
      if (status === "active") refresh();
    });
    teardown = () => {
      appState.remove();
      if (channel) void supabase().removeChannel(channel);
    };
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    subscribers = Math.max(0, subscribers - 1);
    if (subscribers === 0) {
      teardown?.();
      teardown = null;
    }
  };
}

/** App-wide Live News state. Any number of screens may use it; they share one channel. */
export function useLiveNews() {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: LIVE_QUERY_KEY,
    queryFn: () => fetchLiveSnapshot(client.getQueryData<LiveSnapshot>(LIVE_QUERY_KEY)),
    staleTime: Infinity,
    refetchInterval: false,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  useEffect(() => retainLiveChannel(client), [client]);

  return query;
}

/**
 * The ticker lines still in date. One timer for the next expiry (no polling), so a
 * headline leaves open screens on time even when no fresh snapshot arrives.
 */
export function useActiveTicker(lines: readonly TickerLine[] | undefined): TickerLine[] {
  const [now, setNow] = useState(() => Date.now());
  const list = lines ?? [];
  const key = list.map((line) => `${line.id}:${line.expiresAt ?? ""}`).join("|");
  useEffect(() => {
    // Measured from the last `now`, so a line that expired since then fires at once.
    const next = nextTickerExpiry(list, now);
    if (next === null) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(Math.max(0, next - Date.now()) + 250, 2_147_000_000));
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key captures the lines
  }, [key, now]);
  return activeTicker(list, now);
}

function randomId(): string {
  const bytes = "0123456789abcdef";
  let out = "";
  for (let i = 0; i < 32; i += 1) out += bytes[Math.floor(Math.random() * 16)];
  return out;
}

async function likerId(): Promise<string> {
  const known = await readJson<string | null>(LIKER_FILE, null);
  if (typeof known === "string" && known.length >= 8) return known;
  const fresh = randomId();
  await writeJson(LIKER_FILE, fresh);
  return fresh;
}

export async function hasLiked(broadcastId: string): Promise<boolean> {
  const liked = await readJson<string[]>(LIKED_FILE, []);
  return Array.isArray(liked) && liked.includes(broadcastId);
}

/** One like per phone (or account) per broadcast. Returns the new total, or null when it failed. */
export async function likeBroadcast(broadcastId: string): Promise<number | null> {
  const liked = await readJson<string[]>(LIKED_FILE, []);
  await writeJson(LIKED_FILE, [broadcastId, ...(Array.isArray(liked) ? liked : []).filter((id) => id !== broadcastId)].slice(0, 20));
  try {
    const total = await run<number>("live_like", supabase().rpc("live_like", { p_broadcast_id: broadcastId, p_liker: await likerId() }) as unknown as PromiseLike<{ data: number | null; error: null }>);
    return typeof total === "number" ? total : null;
  } catch {
    return null;
  }
}
