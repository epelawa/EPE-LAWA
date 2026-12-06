"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "../../lib/supabase.client";

/**
 * Keeps the open inbox current: a private realtime channel (only this member
 * can join "dm-user:<their id>") signals new messages, and a light poll of the
 * unread total covers dropped sockets. Either one refreshes the server list.
 */
export default function InboxLive({ userId }: { userId: string }) {
  const router = useRouter();
  useEffect(() => {
    const db = createClient();
    let last: number | null = null;
    let stopped = false;
    const refresh = () => { if (!stopped) router.refresh(); };
    const poll = async () => {
      if (document.visibilityState !== "visible") return;
      const { data, error } = await db.rpc("dm_unread_total");
      if (stopped || error || typeof data !== "number") return;
      if (last !== null && data !== last) refresh();
      last = data;
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 30_000);
    let channel: ReturnType<typeof db.channel> | null = null;
    void (async () => {
      try {
        await db.realtime.setAuth();
        if (stopped) return;
        channel = db.channel(`dm-user:${userId}`, { config: { private: true } })
          .on("broadcast", { event: "inbox" }, () => refresh())
          .subscribe();
      } catch { /* polling still runs */ }
    })();
    return () => { stopped = true; window.clearInterval(timer); if (channel) void db.removeChannel(channel); };
  }, [router, userId]);
  return null;
}
