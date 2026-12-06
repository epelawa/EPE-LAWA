import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "../../../components/site-link";
import { createClient } from "../../../lib/supabase";
import { formatLagosDateTime } from "../../../lib/dates";
import { EmptyPanel, Notice, PageFrame } from "../../../components/design-system";
import { orderByIds } from "../../../lib/member-social";
import styles from "../forum.module.css";

export const metadata: Metadata = { title: "Following · Village Square", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

type Thread = { id: string; slug: string; title: string; post_count: number; last_activity_at: string | null; category_id: string; solved_post_id: string | null };

const REASON: Record<string, string> = {
  member_started: "Started by someone you follow",
  member_replied: "Someone you follow replied",
  thread: "A discussion you follow",
};

/** The member's own feed: discussions they follow plus activity from members they follow. */
export default async function ForumFollowingPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent("/forum/following")}`);
  const feed = await supabase.rpc("forum_following_threads", { p_limit: 50, p_offset: 0 });
  const rows = (feed.data ?? []) as { thread_id: string; reason: string }[];
  const ids = rows.map((row) => row.thread_id);
  const reasons = new Map(rows.map((row) => [row.thread_id, row.reason]));
  const [{ data: threadRows, error }, { data: categories }] = ids.length
    ? await Promise.all([
      supabase.from("forum_threads").select("id,slug,title,post_count,last_activity_at,category_id,solved_post_id").in("id", ids),
      supabase.from("forum_categories").select("id,name").eq("is_active", true).limit(50),
    ])
    : [{ data: [], error: null }, { data: [] }];
  const threads = orderByIds((threadRows ?? []) as Thread[], ids);
  const categoryName = new Map((categories ?? []).map((row) => [row.id as string, row.name as string]));
  return <PageFrame className={`forum-shell ${styles.shell}`}>
    <header className={styles.appBar}>
      <div className={styles.appBarCopy}>
        <h1 className={styles.appTitle}>Following</h1>
        <p className={styles.appSub}>Discussions you follow and what the members you follow are talking about.</p>
      </div>
      <div className={styles.appBarActions}><Link className="btn-secondary" href="/forum">All conversations</Link></div>
    </header>
    {feed.error || error ? <Notice role="alert" tone="danger">Your feed could not be loaded. Please try again in a moment.</Notice>
      : threads.length === 0 ? <EmptyPanel title="Nothing here yet" description="Follow members from their profile, or reply to a discussion. You'll see that activity here." actions={<Link className="btn-primary" href="/forum">Browse the forum</Link>} />
      : <ul className={styles.chatList}>{threads.map((thread) => <li key={thread.id} className={styles.chatRow}>
        <span className={styles.avatar} aria-hidden="true">{thread.title.trim().slice(0, 1).toLocaleUpperCase("en-NG") || "•"}</span>
        <div className={styles.chatMain}>
          <h2 className={styles.chatTitle}><Link href={`/forum/thread/${encodeURIComponent(thread.slug)}`}>{thread.title}</Link>{thread.solved_post_id ? <span className={styles.solvedBadge}>✓ Solved</span> : null}</h2>
          <p className={styles.chatMeta}>{REASON[reasons.get(thread.id) ?? "thread"]} · {categoryName.get(thread.category_id) ?? "Forum"}{thread.last_activity_at ? <> · <time dateTime={thread.last_activity_at}>{formatLagosDateTime(thread.last_activity_at)} Epe time</time></> : null}</p>
        </div>
        <span className={styles.badge} aria-label={`${thread.post_count} posts`}>{thread.post_count}</span>
      </li>)}</ul>}
  </PageFrame>;
}
