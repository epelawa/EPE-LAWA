/**
 * Live News on the phone: the broadcast on air and the breaking ticker.
 *
 * Read once, then kept current by the public Realtime topic "live-news"
 * (database triggers push status, likes and ticker changes) — no polling.
 * The channel rides on the same Supabase socket as maintenance, so it costs
 * no extra connection. When the app returns to the foreground it reads once,
 * in case a change happened while the phone was asleep.
 */
import { useEffect } from "react";
import { AppState } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { rows, run, supabase } from "../../lib/supabase";
import { readJson, writeJson } from "../../lib/storage";
import { cleanTicker, LIVE_COLUMNS, LIVE_QUERY_KEY, LIVE_TOPIC, toBroadcast, type LiveRow, type LiveSnapshot } from "./core";

export * from "./core";

const LIKER_FILE = "live-liker.v1";
const LIKED_FILE = "live-liked.v1";

export async function fetchLiveSnapshot(): Promise<LiveSnapshot> {
  const db = supabase();
  const [live, ticker] = await Promise.all([
    run<LiveRow>("live_broadcasts", db.from("live_broadcasts").select(LIVE_COLUMNS).in("status", ["live", "paused"]).order("started_at", { ascending: false }).limit(1).maybeSingle() as unknown as PromiseLike<{ data: LiveRow | null; error: null }>).catch(() => null),
    rows<unknown>("news_ticker", db.from("news_ticker").select("id,text,url,tone").order("created_at", { ascending: false }).limit(8) as unknown as PromiseLike<{ data: unknown[] | null; error: null }>).catch(() => []),
  ]);
  const broadcast = toBroadcast(live);
  return { broadcast: broadcast && broadcast.status !== "ended" ? broadcast : null, ticker: cleanTicker(ticker) };
}

/** App-wide Live News state; mount once (home screen) — other screens read the cache. */
export function useLiveNews() {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: LIVE_QUERY_KEY,
    queryFn: fetchLiveSnapshot,
    staleTime: Infinity,
    refetchInterval: false,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  useEffect(() => {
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
          if (status === "SUBSCRIBED") {
            if (connectedOnce) refresh();
            connectedOnce = true;
          }
        });
    } catch {
      channel = null;
    }
    const appState = AppState.addEventListener("change", (status) => {
      if (status === "active") refresh();
    });
    return () => {
      appState.remove();
      if (channel) void supabase().removeChannel(channel);
    };
  }, [client]);

  return query;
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
