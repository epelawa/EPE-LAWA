import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "../../components/site-link";
import { createClient } from "../../lib/supabase";
import { publicMediaUrl } from "../../lib/media";
import { formatLagosDateTime } from "../../lib/dates";
import { EmptyPanel, Notice, PageFrame } from "../../components/design-system";
import { buildOrIlikeContains } from "../../lib/postgrest-search";
import type { InboxRow } from "../../lib/member-social";
import InboxLive from "./inbox-live";
import styles from "../members/social.module.css";

export const metadata: Metadata = { title: "Messages · EPE LAWA", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<{ q?: string }> };
type MemberHit = { user_id: string; handle: string; display_name: string; avatar_key: string | null };

/** The member's direct-message inbox, plus a member search to start a new conversation. */
export default async function MessagesPage({ searchParams }: Props) {
  const { q } = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent("/messages")}`);
  // Letters, digits, spaces, "_" "." "-" only: the term goes into a PostgREST or() filter.
  const query = typeof q === "string" ? q.trim().replace(/^@/, "").replace(/[^\p{L}\p{N} _.-]/gu, "").slice(0, 40).trim() : "";
  const [{ data, error }, hits] = await Promise.all([
    supabase.rpc("dm_inbox", { p_limit: 100 }),
    query.length >= 2
      ? supabase.from("profiles").select("user_id,handle,display_name,avatar_key").is("deleted_at", null).neq("user_id", user.id)
        .or(buildOrIlikeContains(["handle", "display_name"], query)).limit(12)
      : Promise.resolve({ data: [] as MemberHit[], error: null }),
  ]);
  const rows = (data ?? []) as InboxRow[];
  const members = (hits.data ?? []) as MemberHit[];
  return <PageFrame className={styles.shell}>
    <InboxLive userId={user.id} />
    <header className={styles.identity}>
      <div className={styles.names}>
        <h1 className={styles.name}>Messages</h1>
        <p className={styles.meta}>Private conversations with other members. Only the two of you can read them.</p>
      </div>
    </header>
    <form className={styles.search} action="/messages" method="get" role="search">
      <label className="sr-only" htmlFor="member-search">Find a member to message</label>
      <input id="member-search" className="input" type="search" name="q" defaultValue={query} placeholder="Find a member by name or @handle" maxLength={40} />
      <button className="btn-secondary" type="submit">Find</button>
    </form>
    {query.length >= 2 ? <section aria-label="Members found">
      {members.length === 0 ? <p className={styles.hint}>No members match “{query}”.</p> : <ul className={styles.list}>{members.map((member) => {
        const avatar = publicMediaUrl(member.avatar_key);
        return <li key={member.user_id}><Link className={styles.row} href={`/members/${member.handle}`}>
          <span className={styles.avatarSm} aria-hidden="true">{avatar ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={avatar} alt="" width={44} height={44} /> : (member.display_name || member.handle).trim().slice(0, 1).toLocaleUpperCase("en-NG")}</span>
          <span className={styles.rowMain}><span className={styles.rowTitle}>{member.display_name || `@${member.handle}`}</span><span className={styles.rowSub}>@{member.handle} · open profile to message</span></span>
        </Link></li>;
      })}</ul>}
    </section> : null}
    {error ? <Notice role="alert" tone="danger">Your messages could not be loaded. Please try again in a moment.</Notice>
      : rows.length === 0 ? <EmptyPanel title="No conversations yet" description="Open a member's profile and choose Message, or find someone above." actions={<Link className="btn-primary" href="/forum">Visit the Village Square</Link>} />
      : <ul className={styles.list} aria-label="Conversations">{rows.map((row) => {
        const avatar = publicMediaUrl(row.other_avatar_key);
        return <li key={row.conversation_id}><Link className={row.unread ? `${styles.row} ${styles.rowUnread}` : styles.row} href={`/messages/${row.conversation_id}`}>
          <span className={styles.avatarSm} aria-hidden="true">{avatar ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={avatar} alt="" width={44} height={44} /> : row.other_name.replace(/^@/, "").trim().slice(0, 1).toLocaleUpperCase("en-NG") || "•"}</span>
          <span className={styles.rowMain}>
            <span className={styles.rowTitle}>{row.other_name}{row.other_verified ? " ✓" : ""}{row.muted ? " · 🔕" : ""}{row.blocked ? " · Blocked" : ""}</span>
            <span className={styles.rowSub}>{row.last_body ? `${row.last_from_me ? "You: " : ""}${row.last_body}` : "No messages yet"}</span>
            <span className={styles.muted}><time dateTime={row.last_message_at}>{formatLagosDateTime(row.last_message_at)}</time></span>
          </span>
          {row.unread ? <span className={styles.unread} aria-label={`${row.unread} unread`}>{row.unread > 99 ? "99+" : row.unread}</span> : null}
        </Link></li>;
      })}</ul>}
  </PageFrame>;
}
