"use client";

import { useEffect, useState } from "react";
import Link from "../../components/site-link";
import { useMember } from "../../lib/use-member";
import styles from "./forum.module.css";

/**
 * "Messages" shortcut with the member's unread conversation count. Rendered on
 * CDN-shared pages, so it reads in the browser with the member's own session
 * (dm_unread_total only counts their own conversations). Signed-out visitors
 * see nothing and make no requests.
 */
export function ForumMessagesLink() {
  const member = useMember();
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    setUnread(0);
    if (!member.signedIn) return;
    let active = true;
    let timer: number | undefined;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const { createClient } = await import("../../lib/supabase.client");
        const { data, error } = await createClient().rpc("dm_unread_total");
        if (active && !error && typeof data === "number") setUnread(data);
      } catch { /* keep the last count */ }
    };
    void check();
    timer = window.setInterval(() => void check(), 60_000);
    const onVisible = () => void check();
    document.addEventListener("visibilitychange", onVisible);
    return () => { active = false; window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [member.signedIn, member.userId]);
  if (!member.signedIn) return null;
  return <Link className={`btn-secondary ${styles.messagesLink}`} href="/messages" aria-label={unread ? `Messages, ${unread} unread` : "Messages"}>
    <span aria-hidden="true">💬</span> Messages{unread ? <span className={styles.messagesBadge} aria-hidden="true">{unread > 99 ? "99+" : unread}</span> : null}
  </Link>;
}
