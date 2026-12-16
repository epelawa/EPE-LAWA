import type { Metadata } from "next";
import Link from "../../components/site-link";
import { pageMetadata } from "../../lib/metadata";
import { CONTACT_EMAIL } from "../../lib/site-identity";
import { SOCIAL_LINKS } from "../../lib/social";
import { PageFrame, PageIntro, Panel, SectionHeading, TextLink } from "../../components/design-system";
import EnquiryForm from "../../components/enquiry-form";
import { publicDb } from "../../lib/supabase-public";
import { renderInlineText } from "../../lib/structured-text";
import styles from "./about.module.css";

// Same public content for every visitor: rebuild at most every 60 minutes, CDN serves the rest.
export const revalidate = 3600;

export const metadata: Metadata = pageMetadata({
  title: "About",
  description: "About EPE LAWA, a shared home for news, history, conversation, discovery and local life in Epe Division.",
  path: "/about",
});

const destinations = [
  { href: "/news", label: "News", description: "Local stories from Epe Division, updated through the day." },
  { href: "/itan-ilu-mi", label: "Community history", description: "Sourced memories and records, carefully reviewed." },
  { href: "/tourism", label: "Tourism", description: "Places to visit and visitor information from approved sources." },
  { href: "/business-directory", label: "Local businesses", description: "Find, compare and contact businesses and stores near you." },
  { href: "/forum", label: "Village Square", description: "Private chats, groups and community rooms in the EPE LAWA app." },
  { href: "/radio", label: "EPE LAWA Radio", description: "Live local radio and programmes, wherever you are." },
];

const values = [
  { title: "Clear sources", text: "Every story names where it comes from, and corrections are dated and visible." },
  { title: "Community first", text: "Built for the people of Epe Division and everyone connected to it, at home or abroad." },
  { title: "Private by design", text: "Personal chats are encrypted, with a history key we hold so they restore on a new phone, and we never sell personal data." },
];

type PhotoEntry = { url?: string; alt?: string; credit?: string };

async function editablePage(page: string): Promise<{ body: string; photos: PhotoEntry[] } | null> {
  try {
    const supabase = publicDb();
    const { data, error } = await supabase.from("site_pages").select("body,photos").eq("page", page).maybeSingle();
    if (error || !data) return null;
    const photos = Array.isArray((data as { photos?: unknown }).photos) ? ((data as { photos: PhotoEntry[] }).photos ?? []) : [];
    return { body: (data as { body?: string }).body ?? "", photos };
  } catch { return null; }
}

function paragraphs(body: string) {
  return body.split(/\n\s*\n/).map((text) => text.trim()).filter(Boolean).slice(0, 40);
}

function SocialIcon({ path }: { path: string }) {
  return <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path d={path} fill="currentColor" /></svg>;
}

export default async function AboutPage() {
  const editable = await editablePage("about");
  // Text edited in Admin → Site pages is the "Our story" copy itself (it replaces the built-in wording).
  const story = editable ? paragraphs(editable.body) : [];
  const photos = (editable?.photos ?? []).filter((photo) => typeof photo.url === "string" && photo.url.startsWith("https://") && (photo.alt ?? "").length >= 3);
  return (
    <PageFrame className={styles.page}>
      <PageIntro kicker="About EPE LAWA"
        title={<>News, history and help<br />for Epe Division.</>}
        description="Read what happened in town today, find a trusted business, get directions and keep the stories our elders tell. For people at home in Epe and everyone abroad who still calls it home."
        actions={<div className={styles.heroActions}>
          <TextLink href="/news">Explore the latest</TextLink>
          <ul className={styles.socialPills} aria-label="Follow EPE LAWA">
            {SOCIAL_LINKS.map((social) => (
              <li key={social.id}>
                <a className={`${styles.socialPill} ${styles[social.id]}`} href={social.href} target="_blank" rel="noopener noreferrer" aria-label={social.label}>
                  <SocialIcon path={social.path} />
                </a>
              </li>
            ))}
          </ul>
        </div>}
      />

      <section className={styles.mission} aria-labelledby="mission-title">
        <div className={styles.missionLead}>
          <p className={styles.eyebrow}>Our story</p>
          <h2 id="mission-title">Local answers, written down.</h2>
        </div>
        <div className={`${styles.missionCopy} ui-prose`}>
          {story.length > 0 ? story.map((text, index) => <p key={index}>{renderInlineText(text, `about-${index}`)}</p>) : <>
            <p>EPE LAWA brings together local news, Ìtàn Ilú Mi community history, the Digital Village Square, map and navigation, local businesses and stores, tourism, radio, and Who is Who in Epe.</p>
            <p>Nothing is guessed. A business, a place or a piece of history appears once someone has checked it, and anything you send us privately stays private while it is reviewed.</p>
          </>}
        </div>
        {photos.length > 0 ? (
          <div className={styles.gallery}>
            {photos.map((photo, index) => (
              <figure key={`${photo.url}-${index}`} className={styles.photo}>
                <img src={photo.url} alt={photo.alt ?? ""} width={320} height={240} loading="lazy" />
                <figcaption>{photo.alt}{photo.credit ? <> · {photo.credit}</> : null}</figcaption>
              </figure>
            ))}
          </div>
        ) : null}
      </section>

      <section className={styles.values} aria-label="What we stand for">
        {values.map((value) => (
          <div className={styles.value} key={value.title}>
            <h3>{value.title}</h3>
            <p>{value.text}</p>
          </div>
        ))}
      </section>

      <section className={styles.destinationSection} aria-labelledby="destination-title">
        <SectionHeading
          id="destination-title"
          title="One community, several useful paths."
          description="Start with the area that helps you today. Availability varies by approved records and configured services."
        />
        <div className={styles.destinationGrid}>
          {destinations.map((destination) => (
            <Link className={styles.destinationCard} href={destination.href} key={destination.href}>
              <span className={styles.destinationLabel}>{destination.label}</span>
              <span className={styles.destinationDescription}>{destination.description}</span>
              <span className={styles.destinationArrow} aria-hidden="true">↗</span>
            </Link>
          ))}
        </div>
      </section>

      <section className={styles.follow} aria-labelledby="follow-title">
        <div className={styles.followLead}>
          <h2 id="follow-title">Follow EPE LAWA</h2>
          <p>Stories, videos and community moments, wherever you spend your time online.</p>
        </div>
        <div className={styles.followGrid}>
          {SOCIAL_LINKS.map((social) => (
            <a key={social.id} className={`${styles.followCard} ${styles[social.id]}`} href={social.href} target="_blank" rel="noopener noreferrer" aria-label={social.label}>
              <span className={styles.followIcon}><SocialIcon path={social.path} /></span>
              <span className={styles.followText}>
                <span className={styles.followName}>{social.name}</span>
                <span className={styles.followHandle}>{social.handle}</span>
                <span className={styles.followBlurb}>{social.blurb}</span>
              </span>
              <span className={styles.followArrow} aria-hidden="true">↗</span>
            </a>
          ))}
        </div>
      </section>

      <div className="ui-split">
        <Panel>
          <SectionHeading title="How we work" />
          <div className="ui-prose">
            <p>We name our sources, date our corrections and keep private information private. Public pages use approved records; when we do not know something, the page says so instead of filling the gap.</p>
            <p>The people behind EPE LAWA are its founding team. Editorial staff details will appear here once confirmed.</p>
          </div>
          <div className="ui-actions">
            <TextLink href="/guidelines">Read our guidelines</TextLink>
            <TextLink href="/privacy">How your data is handled</TextLink>
          </div>
        </Panel>
        <aside className="ui-sidebar">
          <Panel className="ui-subtle">
            <SectionHeading title="Want to reach the team?" />
            <p className="ui-muted">Open a support ticket and follow the reply from one private link, or email the team at <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
            <TextLink href="/support">Open a support ticket</TextLink>
            <TextLink href="/contact">All the ways to reach us</TextLink>
          </Panel>
          <Panel className="ui-stack-sm" id="corrections">
            <div className="ui-row">
              <h2>Correction requests</h2>
            </div>
            {process.env.ENQUIRY_INTAKE_ENABLED === "true" ? <>
              <p className="ui-muted">Found a mistake on any EPE LAWA page? Tell us what is wrong and what it should say. Requests go to a private staff queue and we reply by email. Do not include passwords or payment details.</p>
              <EnquiryForm kind="correction" privacyHref="/privacy" />
            </> : <p className="ui-muted" role="status">The correction form is temporarily unavailable. Please check back later; nothing can be submitted right now.</p>}
          </Panel>
        </aside>
      </div>
    </PageFrame>
  );
}
