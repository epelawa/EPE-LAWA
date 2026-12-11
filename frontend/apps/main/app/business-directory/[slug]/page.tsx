import type { Metadata } from "next";
import Link from "../../../components/site-link";
import { notFound } from "next/navigation";
import { failCachedRender } from "../../../lib/cached-render";
import { publicDb } from "../../../lib/supabase-public";
import { Suspense } from "react";
import { publicMediaUrl } from "../../../lib/media";
import { logoDisplayUrl as businessLogoUrl } from "../../../lib/media";
import { pageMetadata } from "../../../lib/metadata";
import { parseBusinessHours, hourRows } from "../../../lib/business-hours";
import OpenNowBadge from "../../../components/open-now-badge";
import ClaimNotice from "./claim-notice";
import { SUMMARY_COLUMNS, directionsHref, directoryHref, formatPhone, mapAskHref, reportListingHref, safeWebsite, telHref, websiteLabel, whatsappHref, type BusinessSummary } from "../../../lib/business-directory";
import { EmptyPanel, PageFrame } from "../../../components/design-system";
import { MapPinIcon } from "../../../components/icons";
import BusinessLogo from "../../../components/business/business-logo";
import { BusinessCard, Breadcrumbs, CategoryBadge, FeaturedBadge, VerificationBadge } from "../../../components/business/business-ui";
import { ChatIcon, FlagIcon, GlobeIcon, LandmarkIcon, MailIcon, PhoneIcon, SparkleIcon } from "../../../components/business/business-icons";
import HoursTable from "./hours-table";
import ShareListingButton from "./share-button";
import ClaimBusinessModal from "./claim-modal";
import BusinessContactLinks from "./contact-links";
import styles from "./profile.module.css";
import { range12h } from "../../../lib/clock12";

type Props = { params: Promise<{ slug: string }> };

// Served from the CDN cache; refreshed when staff change a business (lib/public-refresh.ts)
// and at least every 15 minutes (featured listings end on a timer).
export const revalidate = 900;
export async function generateStaticParams() { return []; }
type Business = { id: string; slug: string; name: string; category_slug: string; category_label: string; description: string | null; area: string | null; address: string | null; landmark: string | null; phone: string | null; whatsapp: string | null; email: string | null; website: string | null; hours: Record<string, unknown> | null; is_verified: boolean; logo_key: string | null };
type PhotoRow = { media_assets: { object_key: string; provider: string } | null; alt_text: string | null };

const PROFILE_COLUMNS = "id,slug,name,category_slug,category_label,description,area,address,landmark,phone,whatsapp,email,website,hours,is_verified,logo_key";
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  try {
    const db = publicDb();
    const { data, error } = await db.from("published_businesses").select("name,category_label,description,area,logo_key").eq("slug", slug).maybeSingle();
    if (error) failCachedRender("business profile");
    if (data?.name) {
      const summary = (data.description ?? "").replace(/\s+/g, " ").trim();
      const description = summary ? (summary.length > 158 ? `${summary.slice(0, 155).trimEnd()}…` : summary) : `${data.name}: ${data.category_label}${data.area ? ` in ${data.area}` : ""}. Contact details and information on EPE LAWA.`;
      const base = pageMetadata({ title: data.name, description, path: `/business-directory/${encodeURIComponent(slug)}` });
      const logo = businessLogoUrl(data.logo_key);
      return logo ? { ...base, openGraph: { ...base.openGraph, images: [{ url: logo, alt: `${data.name} logo` }] } } : base;
    }
  } catch (error) {
    // A failed read must not cache a generic, noindex title (see lib/cached-render.ts).
    if (error instanceof Error && error.message === "business profile unavailable") throw error;
    failCachedRender("business profile");
  }
  return { title: "Business profile", robots: { index: false } };
}

export default async function BusinessProfilePage({ params }: Props) {
  const { slug } = await params;
  let business: Business | null = null, failed = false, photos: PhotoRow[] = [], claimed = false, featured = false, related: BusinessSummary[] = [];
  try {
    const db = publicDb();
    const result = await db.from("published_businesses").select(PROFILE_COLUMNS).eq("slug", slug).maybeSingle();
    if (result.error) failed = true;
    else {
      business = result.data as Business | null;
      if (business) {
        const [photoResult, claimResult, featuredResult, relatedResult] = await Promise.all([
          db.from("business_photos").select("alt_text,media_assets(object_key,provider)").eq("business_id", business.id).order("sort_order", { ascending: true }).limit(12),
          db.from("businesses").select("owner_user_id").eq("id", business.id).maybeSingle(),
          db.from("business_featured").select("ends_at").eq("business_id", business.id).gt("ends_at", new Date().toISOString()).limit(1),
          db.from("published_businesses").select(SUMMARY_COLUMNS).eq("category_slug", business.category_slug).neq("id", business.id).order("is_verified", { ascending: false }).order("name").limit(3),
        ]);
        photos = ((photoResult.data ?? []) as unknown) as PhotoRow[];
        claimed = Boolean((claimResult.data as { owner_user_id: string | null } | null)?.owner_user_id);
        featured = (featuredResult.data ?? []).length > 0;
        related = relatedResult.error ? [] : ((relatedResult.data ?? []) as unknown as BusinessSummary[]);
      }
    }
  } catch { failed = true; }
  if (!business && !failed) notFound();
  if (failed) failCachedRender("business profile");
  if (!business) return <PageFrame><EmptyPanel as="h1" title="Business profile unavailable" description="Please try again later." actions={<Link className="btn-secondary" href={`/business-directory/${encodeURIComponent(slug)}`}>Try again</Link>} /></PageFrame>;

  const b = business;
  const logo = businessLogoUrl(b.logo_key);
  const hours = parseBusinessHours(b.hours);
  const wa = whatsappHref(b.whatsapp);
  const tel = telHref(b.phone);
  const website = safeWebsite(b.website);
  const directions = directionsHref(b.address, b.area);
  const email = b.email && EMAIL.test(b.email.trim()) ? b.email.trim() : null;
  const hasActions = Boolean(wa || tel || website || directions);
  const gallery = photos.map((photo) => ({ url: photo.media_assets ? publicMediaUrl(photo.media_assets.object_key) : null, alt: photo.alt_text ?? b.name })).filter((photo) => photo.url);
  const info: Array<{ label: string; icon: React.ReactNode; value: React.ReactNode }> = [];
  if (b.address) info.push({ label: "Address", icon: <MapPinIcon size={18} />, value: b.address });
  // The area is already in the address line when the address names it; say it once.
  if (b.area && !(b.address ?? "").toLowerCase().includes(b.area.toLowerCase())) info.push({ label: "Area", icon: <MapPinIcon size={18} />, value: b.area });
  if (b.landmark) info.push({ label: "Landmark", icon: <LandmarkIcon />, value: b.landmark });
  if (tel && b.phone) info.push({ label: "Phone", icon: <PhoneIcon />, value: <a href={tel}>{formatPhone(b.phone)}</a> });
  if (wa && b.whatsapp && b.whatsapp.replace(/\D/g, "") !== (b.phone ?? "").replace(/\D/g, "")) info.push({ label: "WhatsApp", icon: <ChatIcon />, value: <a href={wa} target="_blank" rel="noopener noreferrer">{formatPhone(b.whatsapp)}<span className="sr-only"> (opens WhatsApp)</span></a> });
  if (email) info.push({ label: "Email", icon: <MailIcon />, value: <a href={`mailto:${email}`}>{email}</a> });
  if (website) info.push({ label: "Website", icon: <GlobeIcon />, value: <a href={website} target="_blank" rel="noopener noreferrer">{websiteLabel(website)}<span className="sr-only"> (opens in a new tab)</span></a> });

  // LocalBusiness structured data from stored fields only: no ratings, no invented hours or geo.
  const jsonLd: Record<string, unknown> = { "@context": "https://schema.org", "@type": "LocalBusiness", name: b.name };
  if (b.description) jsonLd.description = b.description;
  if (logo) jsonLd.logo = logo;
  if (b.phone && tel) jsonLd.telephone = b.phone;
  if (email) jsonLd.email = email;
  if (website) jsonLd.url = website;
  if (b.address) jsonLd.address = { "@type": "PostalAddress", streetAddress: b.address, ...(b.area && !/^online$/i.test(b.area) ? { addressLocality: b.area } : {}) };

  // With no description, hours, photos or claim notice the main column would be an empty gap on desktop;
  // the side cards then flow as one responsive grid instead.
  const hasMain = Boolean(b.description || Object.keys(hours).length || gallery.length);
  const hourList = hourRows(hours).map((row) => ({ day: row.day, label: row.label, text: row.range ? range12h(row.range) : "Closed", closed: !row.range }));
  const openDays = hourList.filter((row) => !row.closed).length;
  const askMap = b.area && /^online$/i.test(b.area) && !b.address ? null : mapAskHref(b.name, b.address, b.area);
  const profilePath = `/business-directory/${encodeURIComponent(b.slug)}`;
  return <div className={`${styles.page} page-full-bleed`}>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
    <header className={styles.identityBand}>
      <div className={styles.container}>
        <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Businesses", href: "/business-directory" }, { label: b.category_label, href: directoryHref({ category: b.category_slug }) }, { label: b.name }]} />
        <div className={styles.identity}>
          <BusinessLogo src={logo} name={b.name} size="lg" alt={logo ? `${b.name} logo` : ""} />
          <div className={styles.identityText}>
            <div className={styles.badges}>
              <CategoryBadge href={directoryHref({ category: b.category_slug })}>{b.category_label}</CategoryBadge>
              {b.is_verified ? <VerificationBadge /> : null}
              {featured ? <FeaturedBadge /> : null}
            </div>
            <h1 className={styles.name}>{b.name}</h1>
            <div className={styles.metaRow}>
              {b.area || b.address ? <p className={styles.place}><MapPinIcon size={16} />{b.area || b.address}</p> : null}
              {Object.keys(hours).length ? <OpenNowBadge hours={hours} /> : null}
              <ShareListingButton name={b.name} path={profilePath} />
            </div>
          </div>
        </div>
        {hasActions ? <BusinessContactLinks slug={b.slug} name={b.name} phone={b.phone ? formatPhone(b.phone) : null} phoneHref={tel} whatsappHref={wa} website={website} directionsHref={directions} /> : <p className={styles.noContact}>This listing has no public contact details yet.</p>}
      </div>
    </header>

    <div className={`${styles.container} ${styles.layout} ${hasMain ? "" : styles.layoutSingle}`}>
      <div className={styles.main} hidden={!hasMain}>
        {b.description ? <section className={styles.card} aria-labelledby="business-about">
          <h2 id="business-about">About {b.name}</h2>
          {b.description.split(/\n{2,}/).map((para) => para.trim()).filter(Boolean).map((para, index) => <p key={index} className={styles.description}>{para}</p>)}
        </section> : null}

        {Object.keys(hours).length ? <section className={styles.card} aria-labelledby="business-hours">
          <div className={styles.cardHead}>
            <h2 id="business-hours">Opening hours</h2>
            <span className={styles.cardHeadMeta}><OpenNowBadge hours={hours} /><span>Epe time</span></span>
          </div>
          <HoursTable rows={hourList} />
          <p className={styles.hoursNote}>{openDays === 7 ? "Open every day." : `Open ${openDays} ${openDays === 1 ? "day" : "days"} a week.`} Hours are supplied by the business; call ahead on public holidays.</p>
        </section> : null}

        {gallery.length ? <section className={styles.card} aria-labelledby="business-gallery-heading">
          <h2 id="business-gallery-heading">Photo gallery</h2>
          <ul className={styles.galleryGrid}>{gallery.map((photo, index) => <li key={`${photo.url}-${index}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}<img className={styles.galleryPhoto} src={photo.url as string} alt={photo.alt} loading="lazy" decoding="async" width={480} height={360} />
          </li>)}</ul>
        </section> : null}
      </div>

      <aside className={styles.aside} aria-label="Business details">
        {info.length ? <section className={styles.card} aria-labelledby="business-info">
          <h2 id="business-info">Contact and location</h2>
          <dl className={styles.info}>{info.map((row) => <div key={row.label}><span className={styles.infoIcon} aria-hidden="true">{row.icon}</span><dt>{row.label}</dt><dd>{row.value}</dd></div>)}</dl>
          {askMap ? <Link className={styles.askMap} href={askMap}><SparkleIcon size={18} /><span><strong>Ask Map AI for the way</strong><small>Routes, bike and bus fares from where you are</small></span><span aria-hidden="true" className={styles.askMapArrow}>→</span></Link> : null}
        </section> : askMap ? <section className={styles.card} aria-labelledby="business-info">
          <h2 id="business-info">Contact and location</h2>
          <Link className={styles.askMap} href={askMap}><SparkleIcon size={18} /><span><strong>Ask Map AI for the way</strong><small>Routes, bike and bus fares from where you are</small></span><span aria-hidden="true" className={styles.askMapArrow}>→</span></Link>
        </section> : null}

        <section className={styles.card} aria-labelledby="business-ownership">
          <h2 id="business-ownership">Business ownership</h2>
          {claimed && b.is_verified ? <p className={styles.muted}>This listing is managed by its owner and verified by the EPE LAWA desk.</p> : <>
            <p className={styles.muted}>Owners can claim a listing to keep it accurate. The desk verifies every claim before linking an account; nothing changes until then.</p>
            <div className={styles.claimBlock}><Suspense fallback={null}><ClaimNotice className={styles.notice} /></Suspense><ClaimBusinessModal businessId={b.id} slug={b.slug} /></div>
          </>}
        </section>

        <section className={`${styles.card} ${styles.report}`} aria-labelledby="business-report">
          <h2 id="business-report"><FlagIcon /> Something incorrect?</h2>
          <p className={styles.muted}>Tell the desk what is wrong with this listing and it will be checked.</p>
          <div className={styles.reportActions}>
            <Link className="btn-secondary" href={reportListingHref(b.name)}>Report through support</Link>
          </div>
        </section>
      </aside>
    </div>

    {related.length ? <section className={`${styles.container} ${styles.related}`} aria-labelledby="business-related">
      <div className={styles.relatedHead}>
        <h2 id="business-related">More in {b.category_label}</h2>
        <Link href={directoryHref({ category: b.category_slug })}>See all <span aria-hidden="true">→</span></Link>
      </div>
      <ul className={styles.relatedGrid}>{related.map((r) => <li key={r.id}><BusinessCard business={r} /></li>)}</ul>
    </section> : null}

    <p className={`${styles.container} ${styles.back}`}><Link href="/business-directory"><span aria-hidden="true">←</span> Back to businesses</Link></p>
  </div>;
}
