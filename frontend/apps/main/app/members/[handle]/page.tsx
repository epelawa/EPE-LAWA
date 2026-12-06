import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "../../../components/site-link";
import { createClient } from "../../../lib/supabase";
import { formatLagosDateTime } from "../../../lib/dates";
import { publicMediaUrl } from "../../../lib/media";
import { EmptyPanel, PageFrame } from "../../../components/design-system";
import { cleanHandle, parseProfileCard } from "../../../lib/member-social";
import MemberActions from "./member-actions";
import styles from "../social.module.css";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ handle: string }>; searchParams: Promise<{ tab?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { handle: raw } = await params;
  const handle = cleanHandle(raw);
  // Member pages stay out of search engines; members share them directly.
  return { title: handle ? `@${handle} · EPE LAWA member` : "Member · EPE LAWA", robots: { index: false, follow: false } };
}

type ThreadRow = { id: string; slug: string; title: string; post_count: number; created_at: string; solved_post_id: string | null };
type PostRow = { id: string; thread_id: string; body: string; created_at: string };

/** Public member profile: who they are, their discussions and replies, and social actions. */
export default async function MemberProfilePage({ params, searchParams }: Props) {
  const [{ handle: raw }, { tab }] = await Promise.all([params, searchParams]);
  const handle = cleanHandle(raw);
  if (!handle) notFound();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("member_profile_card", { p_handle: handle });
  if (error) return <PageFrame><EmptyPanel as="h1" title="This profile could not be loaded" description="Please try again in a moment." actions={<Link className="btn-secondary" href={`/members/${handle}`}>Try again</Link>} /></PageFrame>;
  const card = parseProfileCard(data);
  if (!card) notFound();
  const activeTab = tab === "replies" ? "replies" : "threads";
  const avatar = publicMediaUrl(card.avatar_key);

  let threads: ThreadRow[] = [];
  let posts: (PostRow & { thread: { slug: string; title: string } | null })[] = [];
  if (activeTab === "threads") {
    const { data: rows } = await supabase.from("forum_threads").select("id,slug,title,post_count,created_at,solved_post_id")
      .eq("author_id", card.user_id).in("state", ["open", "locked"]).is("deleted_at", null).order("created_at", { ascending: false }).limit(20);
    threads = (rows ?? []) as ThreadRow[];
  } else {
    const { data: rows } = await supabase.from("forum_posts").select("id,thread_id,body,created_at")
      .eq("author_id", card.user_id).eq("state", "visible").order("created_at", { ascending: false }).limit(20);
    const postRows = (rows ?? []) as PostRow[];
    const threadIds = [...new Set(postRows.map((row) => row.thread_id))];
    const { data: threadRows } = threadIds.length ? await supabase.from("forum_threads").select("id,slug,title").in("id", threadIds).in("state", ["open", "locked"]).is("deleted_at", null) : { data: [] };
    const byId = new Map((threadRows ?? []).map((row) => [row.id as string, { slug: row.slug as string, title: row.title as string }]));
    posts = postRows.map((row) => ({ ...row, thread: byId.get(row.thread_id) ?? null })).filter((row) => row.thread);
  }
  const joined = card.joined_at ? new Intl.DateTimeFormat("en-NG", { month: "long", year: "numeric", timeZone: "Africa/Lagos" }).format(new Date(card.joined_at)) : null;

  return <PageFrame className={styles.shell}>
    <section className={styles.card} aria-labelledby="member-name">
      <div className={styles.identity}>
        <span className={styles.avatar} aria-hidden="true">{avatar ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={avatar} alt="" width={84} height={84} /> : card.display_name.replace(/^@/, "").trim().slice(0, 1).toLocaleUpperCase("en-NG") || "•"}</span>
        <div className={styles.names}>
          <h1 className={styles.name} id="member-name">{card.display_name}{card.verified ? <span className={styles.verified}>✓ Verified</span> : null}</h1>
          <span className={styles.handle}>@{card.handle}{card.follows_viewer && !card.is_self ? <> · <span className={styles.followsYou}>Follows you</span></> : null}</span>
          {joined ? <p className={styles.meta}>Member since {joined}</p> : null}
        </div>
      </div>
      {card.bio ? <p className={styles.bio}>{card.bio}</p> : card.is_self ? <p className={styles.hint}>Add a short bio so neighbours know who you are.</p> : null}
      <MemberActions card={card} />
    </section>
    <nav className={styles.tabs} aria-label="Member activity">
      <Link className={activeTab === "threads" ? styles.tabOn : styles.tab} href={`/members/${card.handle}`} aria-current={activeTab === "threads" ? "page" : undefined}>Discussions ({card.threads})</Link>
      <Link className={activeTab === "replies" ? styles.tabOn : styles.tab} href={`/members/${card.handle}?tab=replies`} aria-current={activeTab === "replies" ? "page" : undefined}>Messages ({card.posts})</Link>
    </nav>
    {activeTab === "threads"
      ? threads.length === 0 ? <EmptyPanel title="No discussions yet" description={card.is_self ? "Start one on the Village Square." : `${card.display_name} hasn't started a discussion yet.`} actions={card.is_self ? <Link className="btn-primary" href="/forum/new">Start a discussion</Link> : undefined} />
        : <ul className={styles.list}>{threads.map((thread) => <li key={thread.id}><Link className={styles.row} href={`/forum/thread/${encodeURIComponent(thread.slug)}`}>
          <span className={styles.rowMain}><span className={styles.rowTitle}>{thread.title}{thread.solved_post_id ? " · ✓ Solved" : ""}</span><span className={styles.rowSub}>{thread.post_count} {thread.post_count === 1 ? "message" : "messages"} · <time dateTime={thread.created_at}>{formatLagosDateTime(thread.created_at)}</time></span></span>
        </Link></li>)}</ul>
      : posts.length === 0 ? <EmptyPanel title="No messages yet" description="Public forum messages will appear here." />
        : <ul className={styles.list}>{posts.map((post) => <li key={post.id}><Link className={styles.row} href={`/forum/thread/${encodeURIComponent(post.thread!.slug)}`}>
          <span className={styles.rowMain}><span className={styles.rowTitle}>{post.thread!.title}</span><span className={styles.rowSub}>{post.body.replace(/^(>[^\n]*\n)+\n?/, "").slice(0, 160)}</span><span className={styles.muted}><time dateTime={post.created_at}>{formatLagosDateTime(post.created_at)}</time></span></span>
        </Link></li>)}</ul>}
  </PageFrame>;
}
