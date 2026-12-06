import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "../../../../components/site-link";
import { createClient } from "../../../../lib/supabase";
import { publicMediaUrl } from "../../../../lib/media";
import { EmptyPanel, PageFrame } from "../../../../components/design-system";
import { cleanHandle, parseProfileCard } from "../../../../lib/member-social";
import styles from "../../social.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Connections · EPE LAWA", robots: { index: false, follow: false } };

type Props = { params: Promise<{ handle: string }>; searchParams: Promise<{ list?: string; page?: string }> };
type Row = { user_id: string; handle: string; display_name: string; avatar_key: string | null; verified: boolean; viewer_follows: boolean };
const PAGE = 50;

/** Followers / following of one member (member_follow_list skips removed accounts). */
export default async function ConnectionsPage({ params, searchParams }: Props) {
  const [{ handle: raw }, query] = await Promise.all([params, searchParams]);
  const handle = cleanHandle(raw);
  if (!handle) notFound();
  const list = query.list === "following" ? "following" : "followers";
  const page = Math.max(0, Math.min(200, Number.parseInt(query.page ?? "0", 10) || 0));
  const supabase = await createClient();
  const { data: cardData } = await supabase.rpc("member_profile_card", { p_handle: handle });
  const card = parseProfileCard(cardData);
  if (!card) notFound();
  const { data, error } = await supabase.rpc("member_follow_list", { p_user_id: card.user_id, p_direction: list, p_limit: PAGE + 1, p_offset: page * PAGE });
  const rows = ((data ?? []) as Row[]);
  const more = rows.length > PAGE;
  return <PageFrame className={styles.shell}>
    <header className={styles.identity}>
      <Link className="btn-ghost" href={`/members/${card.handle}`}>← {card.display_name}</Link>
    </header>
    <nav className={styles.tabs} aria-label="Connections">
      <Link className={list === "followers" ? styles.tabOn : styles.tab} href={`/members/${card.handle}/connections?list=followers`} aria-current={list === "followers" ? "page" : undefined}>Followers ({card.followers})</Link>
      <Link className={list === "following" ? styles.tabOn : styles.tab} href={`/members/${card.handle}/connections?list=following`} aria-current={list === "following" ? "page" : undefined}>Following ({card.following})</Link>
    </nav>
    {error ? <EmptyPanel title="This list could not be loaded" description="Please try again in a moment." />
      : rows.length === 0 ? <EmptyPanel title={list === "followers" ? "No followers yet" : "Not following anyone yet"} description="Members appear here when they follow each other." />
      : <ul className={styles.list}>{rows.slice(0, PAGE).map((row) => {
        const avatar = publicMediaUrl(row.avatar_key);
        return <li key={row.user_id}><Link className={styles.row} href={`/members/${row.handle}`}>
          <span className={styles.avatarSm} aria-hidden="true">{avatar ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={avatar} alt="" width={44} height={44} /> : (row.display_name || row.handle).trim().slice(0, 1).toLocaleUpperCase("en-NG")}</span>
          <span className={styles.rowMain}><span className={styles.rowTitle}>{row.display_name || `@${row.handle}`}{row.verified ? " ✓" : ""}</span><span className={styles.rowSub}>@{row.handle}{row.viewer_follows ? " · You follow" : ""}</span></span>
        </Link></li>;
      })}</ul>}
    {more || page > 0 ? <nav className={styles.actions} aria-label="Pages">
      {page > 0 ? <Link className="btn-secondary" href={`/members/${card.handle}/connections?list=${list}&page=${page - 1}`}>Previous</Link> : null}
      {more ? <Link className="btn-secondary" href={`/members/${card.handle}/connections?list=${list}&page=${page + 1}`}>Next</Link> : null}
    </nav> : null}
  </PageFrame>;
}
