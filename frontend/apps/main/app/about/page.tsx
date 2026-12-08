import type { Metadata } from "next";
import Link from "../../components/site-link";
import { pageMetadata } from "../../lib/metadata";
import { CONTACT_EMAIL } from "../../lib/site-identity";
import { PageFrame, PageIntro, Panel, SectionHeading, TextLink } from "../../components/design-system";
import EnquiryForm from "../../components/enquiry-form";
import { publicDb } from "../../lib/supabase-public";
import { renderInlineText } from "../../lib/structured-text";
import styles from "./about.module.css";

export const metadata: Metadata = pageMetadata({
  title: "About",
  description: "About EPE LAWA, a shared web home for news, history, conversation, discovery and local life in Epe Division.",
  path: "/about",
});

const destinations = [
  { href: "/news", label: "News", description: "Published local stories when they are available." },
  { href: "/itan-ilu-mi", label: "Community history", description: "Sourced memories and records, carefully reviewed." },
  { href: "/tourism", label: "Tourism", description: "Places and visitor information from approved sources." },
  { href: "/business-directory", label: "Local businesses", description: "A directory for useful local discovery." },
  { href: "/forum", label: "Village Square", description: "Chats and community groups in the EPE LAWA app." },
  { href: "/radio", label: "EPE LAWA Radio", description: "Listening access with honest stream and programme states." },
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

export default async function AboutPage() {
  const editable = await editablePage("about");
  const bodyBlocks = editable ? paragraphs(editable.body) : [];
  const photos = (editable?.photos ?? []).filter((photo) => typeof photo.url === "string" && photo.url.startsWith("https://") && (photo.alt ?? "").length >= 3);
  return (
    <PageFrame className={styles.page}>
      <PageIntro kicker="About EPE LAWA"
        title={<>Our place.<br />A shared perspective.</>}
        description="A web home for people in Epe Division, Lagos State, and everyone connected to the community."
        actions={<TextLink href="/news">Explore the latest</TextLink>}
      />

      {bodyBlocks.length > 0 || photos.length > 0 ? (
        <section className={`${styles.mission} ui-stack`} aria-label="From the EPE LAWA team">
          {bodyBlocks.length > 0 ? (
            <div className={`${styles.missionCopy} ui-prose`}>
              {bodyBlocks.map((text, index) => <p key={index}>{renderInlineText(text, `about-${index}`)}</p>)}
            </div>
          ) : null}
          {photos.length > 0 ? (
            <div className={`${styles.missionCopy} ui-prose`} style={{ display: "flex", flexWrap: "wrap", gap: 14 }}>
              {photos.map((photo, index) => (
                <figure key={`${photo.url}-${index}`} className="ui-stack-sm" style={{ maxWidth: 260, margin: 0 }}>
                  <img src={photo.url} alt={photo.alt ?? ""} width={260} height={195} style={{ borderRadius: 10, objectFit: "cover", width: "100%", height: "auto" }} loading="lazy" />
                  <figcaption className="ui-meta">{photo.alt}{photo.credit ? <> · {photo.credit}</> : null}</figcaption>
                </figure>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      <section className={styles.mission} aria-labelledby="mission-title">
        <div className={styles.missionLead}>
          <h2 id="mission-title">Useful local knowledge should feel close, clear and considered.</h2>
        </div>
        <div className={`${styles.missionCopy} ui-prose`}>
          <p>EPE LAWA brings together local news, Ìtàn Ilú Mi community history, the Digital Village Square, map and navigation, local businesses, tourism, radio, and Who is Who in Epe.</p>
          <p>We make room for discovery and participation without filling gaps with guesses. Information and listings appear when they are approved; private contributions stay private while they are reviewed.</p>
        </div>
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

      <div className="ui-split">
        <Panel>
          <SectionHeading title="Built with care." />
          <div className="ui-prose">
            <p>Clear sources, thoughtful discussion and respect for private information guide the work. Public pages use approved records, and unknown details remain unknown rather than being invented.</p>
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
