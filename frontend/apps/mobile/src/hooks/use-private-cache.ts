/**
 * Signed in: restores this member's sealed cache (chat list, unread counts,
 * notifications, profile — lib/private-cache.ts) as soon as the session is
 * known, keeps it up to date, and reads the top chats into memory so they open
 * with their messages on the first frame. Nothing runs for guests.
 */
import { useEffect } from "react";
import { queryClient } from "../lib/query-client";
import { persistPrivateCache, restorePrivateCache, warmChats } from "../lib/private-cache";
import { useAuth, type MemberProfile } from "../stores/auth";

export function usePrivateCache(): void {
  const userId = useAuth((s) => s.session?.user.id ?? null);
  useEffect(() => {
    if (!userId) return;
    let stop: (() => void) | null = null;
    let live = true;
    void restorePrivateCache<MemberProfile>(queryClient, userId)
      .then(({ profile }) => {
        if (!live) return;
        // The saved profile fills the header until the fresh one arrives.
        const auth = useAuth.getState();
        if (profile && !auth.profile && auth.session?.user.id === userId && profile.user_id === userId) useAuth.setState({ profile });
        stop = persistPrivateCache<MemberProfile>(queryClient, userId, () => {
          const current = useAuth.getState();
          return current.session?.user.id === userId ? current.profile : null;
        });
        void warmChats(queryClient, userId).catch(() => undefined);
      })
      .catch(() => undefined);
    return () => {
      live = false;
      stop?.();
    };
  }, [userId]);
}
