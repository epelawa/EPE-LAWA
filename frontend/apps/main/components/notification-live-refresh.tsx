"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "../lib/supabase.client";
import { NOTIFICATION_SOUND_EVENT } from "../lib/notification-sound";

/** How often an open, visible dashboard checks for a new notification. */
const CHECK_MS = 60_000;

/**
 * Refresh the member dashboard when a new in-app notification arrives while it is open.
 * Each check reads only the newest notification id (one tiny indexed row), runs only
 * while the tab is visible, and runs at once when the member comes back to the tab.
 */
export default function NotificationLiveRefresh({ userId }: { userId: string }) {
  const router = useRouter();
  useEffect(() => {
    const db = createClient();
    let stopped = false;
    let checking = false;
    let newest: string | null | undefined; // undefined = not read yet
    async function check() {
      if (checking || document.visibilityState !== "visible") return;
      checking = true;
      try {
        const { data, error } = await db.from("notifications").select("id").eq("user_id", userId)
          .order("created_at", { ascending: false }).limit(1);
        if (stopped || error || !data) return;
        const current = (data[0]?.id as string | undefined) ?? null;
        if (newest !== undefined && current && current !== newest) {
          window.dispatchEvent(new CustomEvent(NOTIFICATION_SOUND_EVENT, { detail: { type: NOTIFICATION_SOUND_EVENT, id: current } }));
          router.refresh();
        }
        newest = current;
      } catch {
        // Keep the previous snapshot on network errors and retry later.
      } finally { checking = false; }
    }
    void check();
    const timer = window.setInterval(() => void check(), CHECK_MS);
    const onVisibility = () => { if (document.visibilityState === "visible") void check(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => { stopped = true; window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisibility); };
  }, [router, userId]);
  return null;
}
