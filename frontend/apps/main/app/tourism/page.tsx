import { SubmitButton } from "@epelawa/ui";
import type { Metadata } from "next";
import Link from "../../components/site-link";
import { ArrowUpRightIcon, FilterIcon, MapPinIcon, SearchIcon } from "../../components/icons";
import { publicDb } from "../../lib/supabase-public";
import { PageFrame, PageIntro, Panel, SectionHeading, Notice, EmptyPanel } from "../../components/design-system";
import { submitTourismContribution } from "./actions";
import GuestContactFields from "../../components/guest-contact-fields";
import Image from "next/image";
import { buildOrIlikeContains } from "../../lib/postgrest-search";
import styles from "./tourism.module.css";

export const metadata: Metadata = { title: "Places to visit in Epe", description: "Beaches, shrines, markets, lagoon views and the old town of Epe, each checked by our editors, with directions and visitor notes.", alternates: { canonical: "/tourism" } };
type Destination = { id: string; slug: string; name: string; description: string; visitor_context: string | null; location_label: string | null; published_at: string; source_citation: string; source_url: string | null };
type SearchParams = { q?: string | string[]; page?: string | string[]; submission?: string | string[] };
const PAGE_SIZE = 50;
const MAX_PAGE = 1000;
function first(value: string | string[] | undefined): string { return typeof value === "string" ? value : ""; }
function cleanSearch(value: string | string[] | undefined): string { return first(value).trim().slice(0, 100).replace(/[^\p{L}\p{N} '\u2019-]/gu, " ").replace(/\s+/g, " ").trim(); }
function safePage(value: string | string[] | undefined): number {
  const raw = first(value);
  if (!/^\d{1,6}$/.test(raw)) return 1;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed > 0 ? Math.min(parsed, MAX_PAGE) : 1;
}
function pageHref(page: number, query: string): string {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (page > 1) params.set("page", String(page));
  const suffix = params.toString();
  return suffix ? `/tourism?${suffix}` : "/tourism";
}

export default async function TourismPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const query = cleanSearch(params.q);
  const page = safePage(params.page);
  const submission = first(params.submission);
  const start = (page - 1) * PAGE_SIZE;
  let records: Destination[] = [];
  let hasOlder = false;
  let failed = false;
  let supabase: ReturnType<typeof publicDb> | null = null;
  try {
    supabase = publicDb();
    let request = supabase.from("tourism_destinations").select("id,slug,name,description,visitor_context,location_label,published_at,source_citation,source_url");
    if (query) request = request.or(buildOrIlikeContains(["name", "description"], query));
    const result = await request.order("name", { ascending: true }).order("id", { ascending: true }).range(start, start + PAGE_SIZE);
    if (result.error) { failed = true; console.error("tourism public read failed", { code: result.error.code }); }
    else {
      const rows = (result.data ?? []) as Destination[];
      hasOlder = rows.length > PAGE_SIZE && page < MAX_PAGE;
      records = rows.slice(0, PAGE_SIZE);
    }
  } catch (error) {
    failed = true;
    console.error("tourism public read failed", { reason: error instanceof Error ? error.name : "unknown" });
  }

  return <PageFrame className="ui-stack">
    <PageIntro kicker="Tourism" title="Places to visit in Epe" description="Beaches, shrines, markets, lagoon views and the old town. Every listing has been checked by our editors, with directions and visitor notes." />
    <Notice tone="neutral">We do not guess opening hours, prices, access conditions or locations. Confirm current arrangements with the destination before travelling.</Notice>

    <section className="ui-stack-sm" aria-labelledby="tourism-photo-references">
      <SectionHeading title="Epe in photographs" id="tourism-photo-references" description="Photographs of Epe by local and visiting photographers, each with its credit. These are not approved destination listings." />
      <ul className="ui-grid ui-grid--2 ui-list" aria-label="Epe photo references">
        <li className="ui-card ui-stack-sm">
          <figure className={styles.figure}>
            <Image className={styles.photo} src="/epe-iberekodo-beach.jpg" alt="A sandy shoreline with water, sky and green plants in the foreground." width={1600} height={899} sizes="(max-width: 640px) 100vw, 50vw" />
            <figcaption className={styles.caption}><a href="https://commons.wikimedia.org/wiki/File:Iberekodo_Beach,_Epe,_Lagos.jpg" rel="noreferrer">Iberekodo Beach, Epe, Lagos</a> · Photograph by Tarikhaldun · <a href="https://creativecommons.org/licenses/by-sa/4.0/" rel="license noreferrer">CC BY-SA 4.0</a> · <Link href="/photo-credits">Photo credits</Link></figcaption>
          </figure>
        </li>
        <li className="ui-card ui-stack-sm">
          <figure className={styles.figure}>
            <Image className={styles.photo} src="/epe-through-mangrove.jpg" alt="People in canoes on a tree-lined waterway, seen from another canoe." width={1600} height={1200} sizes="(max-width: 640px) 100vw, 50vw" />
            <figcaption className={styles.caption}><a href="https://commons.wikimedia.org/wiki/File:Through_Epe_Mangrove.jpg" rel="noreferrer">Through Epe Mangrove</a> · Photograph by Dotun55 (Adedotun Ajibade) · <a href="https://creativecommons.org/licenses/by-sa/4.0/" rel="license noreferrer">CC BY-SA 4.0</a> · <Link href="/photo-credits">Photo credits</Link></figcaption>
          </figure>
        </li>
      </ul>
    </section>

    <form method="get" action="/tourism" role="search" aria-label="Search approved tourism destinations" className="ui-toolbar filter-panel">
      <div className="filter-panel__heading"><span className="filter-panel__icon"><FilterIcon/></span><div><h2 className="filter-panel__title">Find a destination</h2></div></div>
      <div className="ui-field"><label className="label" htmlFor="tourism-query">Search approved destinations</label><div className="filter-panel__control"><SearchIcon className="filter-panel__input-icon"/><input className="input" id="tourism-query" name="q" maxLength={100} defaultValue={query} placeholder="Name or description" data-slash-focus /></div></div>
      <button className="btn-primary" type="submit"><SearchIcon size={16}/>Search</button>
    </form>

    {failed ? <EmptyPanel title="Destinations could not be loaded" description="Please try again later. We are not showing unverified destination information." actions={<Link href={pageHref(page, query)} className="btn-secondary">Reload destinations</Link>} /> : records.length === 0 ? <EmptyPanel title={query ? "No approved destinations match" : page > 1 ? "No destinations on this page" : "No approved destinations yet"} description={query ? "There are no published, source-backed destinations matching this search. Try another term or clear the search." : page > 1 ? "There are no older approved destinations on this page." : "We are still checking the first places. Know somewhere visitors should see? Suggest it below and an editor will look into it."} actions={query ? <Link href="/tourism" className="btn-secondary">Clear search</Link> : undefined} /> : <section className="ui-stack-sm" aria-labelledby="destinations-heading">
      <SectionHeading title="Explore destinations" id="destinations-heading" description={<>{records.length} record{records.length === 1 ? "" : "s"} on page {page}</>} />
      <ul className="ui-grid ui-grid--2 ui-list">
        {records.map((item) => <li key={item.id} className={`ui-card ${styles.destination}`}>
          <p className={styles.place}><MapPinIcon size={15} />{item.location_label ?? "Location details not verified"}</p>
          <h3 className={styles.destinationTitle}><Link href={`/tourism/${encodeURIComponent(item.slug)}`}>{item.name}</Link></h3>
          <p className={styles.destinationText}>{item.description}</p>
          {item.visitor_context ? <p className={styles.tip}><strong>Visitor tip</strong>{item.visitor_context}</p> : null}
          {item.source_citation ? <p className="ui-meta">Source: {item.source_url ? <a href={item.source_url} rel="noreferrer">{item.source_citation}</a> : item.source_citation}</p> : null}
          <div className={styles.destinationActions}>
            <Link className="ui-text-link" href={`/tourism/${encodeURIComponent(item.slug)}`}>Destination details<span className="sr-only">: {item.name}</span></Link>
            {item.location_label ? <a className={styles.directions} href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${item.name}, ${item.location_label}, Lagos`)}`} target="_blank" rel="noreferrer">Directions<ArrowUpRightIcon size={14} /><span className="sr-only"> to {item.name} (opens Google Maps)</span></a> : null}
          </div>
        </li>)}
      </ul>
    </section>}
    {page > 1 || hasOlder ? <nav className="ui-actions" aria-label="Tourism pages">{page > 1 ? <Link className="btn-secondary" href={pageHref(page - 1, query)}>Newer destinations</Link> : null}<span className="ui-meta" aria-live="polite">Page {page}</span>{hasOlder ? <Link className="btn-secondary" href={pageHref(page + 1, query)}>Older destinations</Link> : null}</nav> : null}

    <section className="ui-stack" aria-labelledby="contribute-title">
      <SectionHeading title="Suggest a destination" id="contribute-title" description="Anyone can suggest a place — signing in is optional. Contributions stay private until staff verify the source and publication rights. Do not submit sensitive access details or personal residential addresses. Submission is not approval." />
      {submission === "sent" ? <Notice tone="success" role="status">Your suggestion was received privately for editorial review. It is not published.</Notice> : null}
      {submission === "invalid" ? <Notice tone="warning" role="alert">Please check the required fields, HTTPS links, media-rights description and consent.</Notice> : null}
      {submission === "limited" ? <Notice tone="warning" role="alert">Too many suggestions from this network this hour. Please wait a while and try again.</Notice> : null}
      {submission === "contact" ? <Notice tone="warning" role="alert">Add your name and a valid email address so our team can reply, then send the suggestion again.</Notice> : null}
      {submission === "error" ? <Notice tone="danger" role="alert">The private suggestion could not be saved. Please try again in a moment.</Notice> : null}
      <Panel><details className="ui-disclosure"><summary className="btn-primary">Suggest a destination</summary><form action={submitTourismContribution} className="ui-stack">
        <div className="ui-form-grid">
          <div className="ui-field"><label className="label" htmlFor="tourism-name">Destination name</label><input className="input" id="tourism-name" name="name" autoComplete="off" required minLength={2} maxLength={180} /></div>
          <div className="ui-field"><label className="label" htmlFor="tourism-source">Source citation</label><textarea className="input" id="tourism-source" name="source_citation" required minLength={5} maxLength={2000} /></div>
          <div className="ui-field"><label className="label" htmlFor="tourism-description">Description and historical context</label><textarea className="input" id="tourism-description" name="description" required minLength={20} maxLength={12000} /></div>
          <div className="ui-field"><label className="label" htmlFor="tourism-visitor">Visitor context (optional)</label><textarea className="input" id="tourism-visitor" name="visitor_context" maxLength={3000} /></div>
          <div className="ui-field"><label className="label" htmlFor="tourism-visit">Visit details, if documented (optional)</label><textarea className="input" id="tourism-visit" name="visit_details" maxLength={3000} /><p className="ui-meta">Staff will separately verify hours, access, prices and location before publishing any such details.</p></div>
          <div className="ui-field"><label className="label" htmlFor="tourism-source-url">Source URL (optional, HTTPS)</label><input className="input" id="tourism-source-url" name="source_url" type="url" pattern="https://.*" maxLength={1000} /></div>
          <div className="ui-field"><label className="label" htmlFor="tourism-media">Media URL (optional, HTTPS)</label><input className="input" id="tourism-media" name="media_url" type="url" pattern="https://.*" maxLength={1000} /></div>
          <div className="ui-field"><label className="label" htmlFor="tourism-rights">Media rights / permission basis (required if media supplied)</label><textarea className="input" id="tourism-rights" name="media_rights" maxLength={2000} /></div>
        </div>
        <GuestContactFields idPrefix="tourism" />
        <div hidden aria-hidden="true"><label>Leave this field empty<input name="website" autoComplete="off" tabIndex={-1} /></label></div>
        <label className="ui-subtle ui-row"><input type="checkbox" name="consent" value="yes" required /><span>I confirm these details are submitted for private editorial review, the source is identified, and any media rights basis is accurately described. I understand nothing will be published unless provenance and rights are verified.</span></label>
        <div className="ui-actions"><SubmitButton pendingLabel="Submitting…" className="btn-primary" useLegacyClasses>Submit privately for review</SubmitButton></div>
      </form></details></Panel>
    </section>
    <p className="ui-meta">Directions open in Google Maps. Verify the route before travel.</p>
  </PageFrame>;
}
