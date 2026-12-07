import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "../../../components/site-link";
import { createClient } from "../../../lib/supabase";
import { publicMediaUrl } from "../../../lib/media";
import { EmptyPanel, PageFrame } from "../../../components/design-system";
import { cleanHandle, parseProfileCard } from "../../../lib/member-social";
import MemberActions from "./member-actions";
import styles from "../social.module.css";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ handle: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { handle: raw } = await params;
  const handle = cleanHandle(raw);
  // Member pages stay out of search engines; members share them directly.
  return { title: handle ? `@${handle} · EPE LAWA member` : "Member · EPE LAWA", robots: { index: false, follow: false } };
}

/** Public member profile: who they are and the social actions (follow, message in the app, block). */
export default async function MemberProfilePage({ params }: Props) {
  const { handle: raw } = await params;
  const handle = cleanHandle(raw);
  if (!handle) notFound();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("member_profile_card", { p_handle: handle });
  if (error) return <PageFrame><EmptyPanel as="h1" title="This profile could not be loaded" description="Please try again in a moment." actions={<Link className="btn-secondary" href={`/members/${handle}`}>Try again</Link>} /></PageFrame>;
  const card = parseProfileCard(data);
  if (!card) notFound();
  const avatar = publicMediaUrl(card.avatar_key);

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
  </PageFrame>;
}
