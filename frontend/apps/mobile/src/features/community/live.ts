/**
 * Village Square live updates over Supabase Realtime — no timers, no polling.
 *  • forum-thread:<id> "post" (database broadcast, ids only) → fetch that one
 *    post and append it to the cached thread.
 *  • Presence on the same channel → "N here now" (anonymous random keys).
 *  • square-feed "activity" → a "new activity" pill; the list refreshes only
 *    when the reader taps it.
 * The channels exist only while the screen is open.
 */
import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "../../lib/supabase";
import { fetchPostById } from "./queries";
import { mergePost, safePosts } from "./chat";
import type { SquareThreadDetail } from "./types";

type Channel = ReturnType<ReturnType<typeof supabase>["channel"]>;

export function useThreadLive(threadId: string | undefined, slug: string, onNewPost: (postId: string, authorId: string | null) => void): { hereNow: number } {
  const client = useQueryClient();
  const [hereNow, setHereNow] = useState(0);
  const onNew = useRef(onNewPost);
  onNew.current = onNewPost;

  useEffect(() => {
    if (!threadId) return;
    let channel: Channel | null = null;
    let connectedOnce = false;
    const presenceKey = Math.random().toString(36).slice(2, 10);
    try {
      channel = supabase().channel(`forum-thread:${threadId}`, { config: { presence: { key: presenceKey } } });
      channel
        .on("broadcast", { event: "post" }, (message) => {
          const postId = (message.payload as { post_id?: unknown } | undefined)?.post_id;
          if (typeof postId !== "string") return;
          const cached = client.getQueryData<SquareThreadDetail | null>(["thread", slug]);
          if (cached?.posts.some((p) => p.id === postId)) return;
          void fetchPostById(postId)
            .then((post) => {
              if (!post) return;
              client.setQueryData<SquareThreadDetail | null>(["thread", slug], (old) => (old ? { ...old, posts: mergePost(safePosts(old.posts), post) } : old));
              onNew.current(post.id, post.author_id);
            })
            .catch(() => undefined);
        })
        .on("presence", { event: "sync" }, () => {
          if (channel) setHereNow(Object.keys(channel.presenceState()).length);
        })
        .subscribe((status) => {
          if (status !== "SUBSCRIBED" || !channel) return;
          void channel.track({ at: Date.now() }).catch(() => undefined);
          // After a reconnect (tunnel, lift, switched network) catch up once.
          if (connectedOnce) void client.invalidateQueries({ queryKey: ["thread", slug] });
          connectedOnce = true;
        });
    } catch {
      channel = null; // Realtime unavailable: the thread still works with pull-to-refresh.
    }
    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") void client.invalidateQueries({ queryKey: ["thread", slug] });
    });
    return () => {
      appState.remove();
      if (channel) void supabase().removeChannel(channel);
    };
  }, [client, slug, threadId]);

  return { hereNow };
}

/** Number of discussions with new replies since the list was last refreshed. */
export function useSquareActivity(): { fresh: number; reset: () => void } {
  const [ids, setIds] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    let channel: Channel | null = null;
    try {
      channel = supabase()
        .channel("square-feed")
        .on("broadcast", { event: "activity" }, (message) => {
          const threadId = (message.payload as { thread_id?: unknown } | undefined)?.thread_id;
          if (typeof threadId === "string") setIds((old) => (old.has(threadId) ? old : new Set(old).add(threadId)));
        })
        .subscribe();
    } catch {
      channel = null;
    }
    return () => {
      if (channel) void supabase().removeChannel(channel);
    };
  }, []);
  return { fresh: ids.size, reset: () => setIds(new Set()) };
}
