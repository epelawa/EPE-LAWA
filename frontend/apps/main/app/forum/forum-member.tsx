"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useMember } from "../../lib/use-member";
import { publicMediaUrl } from "../../lib/media";
import styles from "./forum.module.css";

/**
 * The forum lists are the same for every visitor, so the server renders them
 * once and the CDN shares them. The parts that belong to one member — the
 * greeting, the unread dots and the unread count per channel — are read here,
 * in the browser, with the member's own session (database rules limit every
 * read to their own rows). Signed-out visitors make no extra requests.
 */
type ForumMember = {
  displayName: string;
  avatarUrl: string | null;
  unreadThreadIds: ReadonlySet<string>;
  unreadByCategory: ReadonlyMap<string, number>;
};

const EMPTY: ForumMember = { displayName: "", avatarUrl: null, unreadThreadIds: new Set(), unreadByCategory: new Map() };
const ForumMemberContext = createContext<ForumMember>(EMPTY);

export function ForumMemberProvider({ children, withProfile = false, withCategories = false }: { children: ReactNode; withProfile?: boolean; withCategories?: boolean }) {
  const member = useMember();
  const [state, setState] = useState<ForumMember>(EMPTY);
  useEffect(() => {
    // A different account (or none): never show the previous member's greeting or unread markers.
    setState(EMPTY);
    if (!member.signedIn || !member.userId) return;
    const expectedUser = member.userId;
    let active = true;
    void import("../../lib/supabase.client").then(async ({ createClient }) => {
      const db = createClient();
      const { data: { session } } = await db.auth.getSession();
      const userId = session?.user?.id;
      if (!userId || userId !== expectedUser) return;
      const [unreadResult, profileResult] = await Promise.all([
        db.rpc("forum_unread_threads", { p_limit: 200 }),
        withProfile ? db.from("profiles").select("display_name,avatar_key,deleted_at").eq("user_id", userId).maybeSingle() : Promise.resolve({ data: null, error: null }),
      ]);
      const unreadIds = !unreadResult.error && Array.isArray(unreadResult.data) ? (unreadResult.data as unknown[]).filter((id): id is string => typeof id === "string") : [];
      const unreadByCategory = new Map<string, number>();
      if (withCategories && unreadIds.length) {
        const { data: unreadThreads } = await db.from("forum_threads").select("id,category_id").in("id", unreadIds);
        for (const row of (unreadThreads ?? []) as { id: string; category_id: string }[]) {
          unreadByCategory.set(row.category_id, (unreadByCategory.get(row.category_id) ?? 0) + 1);
        }
      }
      const profile = !profileResult.error && profileResult.data && !(profileResult.data as { deleted_at: string | null }).deleted_at
        ? profileResult.data as { display_name: string; avatar_key: string | null } : null;
      if (active) setState({ displayName: profile?.display_name ?? "", avatarUrl: publicMediaUrl(profile?.avatar_key), unreadThreadIds: new Set(unreadIds), unreadByCategory });
    }).catch(() => undefined);
    return () => { active = false; };
  }, [member.signedIn, member.userId, withProfile, withCategories]);
  return <ForumMemberContext.Provider value={state}>{children}</ForumMemberContext.Provider>;
}

/** "Hello, name" for members; the community heading for everyone else. */
export function ForumWelcome() {
  const { displayName, avatarUrl, unreadThreadIds } = useContext(ForumMemberContext);
  if (!displayName) {
    return <div className={styles.welcome}>
      <span className={styles.welcomeAvatar} aria-hidden="true">E</span>
      <div>
        <h1 className={styles.appTitle}>Community</h1>
        <p className={styles.appSub}>Epe’s moderated group chat — join in seconds.</p>
      </div>
    </div>;
  }
  const unread = unreadThreadIds.size;
  return <div className={styles.welcome}>
    <span className={styles.welcomeAvatar} aria-hidden="true">{avatarUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={avatarUrl} alt="" width={40} height={40} /> : displayName.trim().slice(0, 1).toLocaleUpperCase("en-NG")}</span>
    <div>
      <h1 className={styles.appTitle}>Hello, {displayName}</h1>
      <p className={styles.appSub}>{unread > 0 ? `${unread} ${unread === 1 ? "conversation has" : "conversations have"} new messages for you.` : "You're all caught up."}</p>
    </div>
  </div>;
}

/** A conversation row; marked unread (bold, with a dot) for the member who has not read it. */
export function ForumThreadRow({ threadId, children, badge }: { threadId: string; children: ReactNode; badge: ReactNode }) {
  const unread = useContext(ForumMemberContext).unreadThreadIds.has(threadId);
  return <li className={styles.chatRow} data-unread={unread ? "true" : undefined}>
    {children}
    {unread ? <span className={styles.unreadDot} aria-label="New messages" /> : null}
    {badge}
  </li>;
}

/** The number of unread conversations in one channel, for the member. */
export function ForumUnreadPill({ categoryId }: { categoryId: string }) {
  const count = useContext(ForumMemberContext).unreadByCategory.get(categoryId);
  return count ? <span className={styles.unreadPill} aria-label={`${count} conversations with new messages`}>{count}</span> : null;
}
