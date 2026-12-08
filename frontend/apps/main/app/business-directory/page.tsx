import type { Metadata } from "next";
import { Suspense } from "react";
import DirectoryLoading from "./directory-loading";
import Link from "../../components/site-link";
import { publicDb } from "../../lib/supabase-public";
import { pageMetadata } from "../../lib/metadata";
import { SearchIcon } from "../../components/icons";
import { BusinessCard } from "../../components/business/business-ui";
import { CloseIcon } from "../../components/business/business-icons";
import { DirectoryFilterSheet, DirectorySortSelect } from "../../components/business/directory-controls";
import { DIRECTORY_PAGE_SIZE, SUMMARY_COLUMNS, directoryHref, parseDirectoryQuery, searchTerm, type BusinessSummary, type DirectoryQuery } from "../../lib/business-directory";
import { buildOrIlikeContains } from "../../lib/postgrest-search";
import SponsorSlot, { AdvertiseCallout } from "../../components/sponsor-slot";
import { DiscoverTabs, MapAiBanner } from "../../components/discover/discover-tabs";
import OpenNowFilter from "../../components/business/open-now-filter";
import { businessOpenNow, parseBusinessHours } from "../../lib/business-hours";
import styles from "./directory.module.css";

type Search = Record<string, string | string[] | undefined>;
type Category = { slug: string; label: string };

export async function generateMetadata({ searchParams }: { searchParams: Promise<Search> }): Promise<Metadata> {
  const query = parseDirectoryQuery(await searchParams);
  const base = pageMetadata({ title: "Business directory", description: "Discover local businesses around Epe: find trusted services, businesses and organisations, each checked by the EPE LAWA desk before it appears.", path: "/business-directory" });
  // Search, filter, sort and deep pages are useful to visitors but are not separate documents for search engines.
  const variant = Boolean(query.q || query.area || query.verified || query.open || query.category || query.sort !== "verified" || query.page > 1);
  return variant ? { ...base, robots: { index: false, follow: true } } : base;
}

/** The few PostgREST builder methods the filters use (loose, so both selects below fit). */
type Filterable = {
  or(filters: string): Filterable;
  eq(column: string, value: unknown): Filterable;
  order(column: string, options?: { ascending?: boolean; nullsFirst?: boolean }): Filterable;
};

/** The search, area, category and verified filters plus the chosen order (shared by both reads below). */
function filteredList<L>(source: L, query: DirectoryQuery): L {
  let list = source as unknown as Filterable;
  const term = searchTerm(query.q);
  if (term) {
    list = list.or(buildOrIlikeContains(["name", "description", "category_label", "area", "address"], term));
  }
  const area = searchTerm(query.area);
  if (area) list = list.or(buildOrIlikeContains(["area", "address"], area));
  if (query.category) list = list.eq("category_slug", query.category);
  if (query.verified) list = list.eq("is_verified", true);
  if (query.sort === "newest") list = list.order("published_at", { ascending: false, nullsFirst: false });
  else if (query.sort === "verified") list = list.order("is_verified", { ascending: false }).order("name", { ascending: true });
  else list = list.order("name", { ascending: true });
  return list.order("id", { ascending: true }) as unknown as L;
}

/** Most listings an "Open now" check reads; far above today's directory size. */
const OPEN_NOW_SCAN = 1000;

/**
 * One page of listings. With "Open now only" the hours of every matching listing are
 * checked on Epe time first, so the filter covers all pages, not just the one on screen.
 */
async function readListings(db: ReturnType<typeof publicDb>, query: DirectoryQuery): Promise<{ data: unknown[] | null; count: number | null; error: { code?: string } | null }> {
  const from = (query.page - 1) * DIRECTORY_PAGE_SIZE;
  if (!query.open) {
    const result = await filteredList(db.from("published_businesses").select(SUMMARY_COLUMNS, { count: "exact" }), query).range(from, from + DIRECTORY_PAGE_SIZE - 1);
    return { data: result.data, count: typeof result.count === "number" ? result.count : null, error: result.error };
  }
  const scan = await filteredList(db.from("published_businesses").select("id,hours"), query).limit(OPEN_NOW_SCAN);
  if (scan.error) return { data: null, count: null, error: scan.error };
  const now = new Date();
  const openIds = ((scan.data ?? []) as unknown as { id: string; hours: unknown }[])
    .filter((row) => businessOpenNow(parseBusinessHours(row.hours), now) === true)
    .map((row) => row.id);
  const pageIds = openIds.slice(from, from + DIRECTORY_PAGE_SIZE);
  if (!pageIds.length) return { data: [], count: openIds.length, error: null };
  const rows = await db.from("published_businesses").select(SUMMARY_COLUMNS).in("id", pageIds);
  if (rows.error) return { data: null, count: null, error: rows.error };
  const order = new Map(pageIds.map((id, index) => [id, index]));
  const data = ((rows.data ?? []) as unknown as { id: string }[]).sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  return { data, count: openIds.length, error: null };
}

async function readDirectory(query: DirectoryQuery) {
  const db = publicDb();
  const [result, cats, live, areaRows] = await Promise.all([
    readListings(db, query),
    db.from("business_categories").select("slug,label").eq("is_active", true).order("sort_order").order("label").limit(100),
    // RLS exposes only live windows (starts_at <= now < ends_at) to the public.
    db.from("business_featured").select("business_id,ends_at").gt("ends_at", new Date().toISOString()).order("ends_at", { ascending: false }).limit(6),
    // Areas that published listings actually use: the filter offers these as a dropdown.
    db.from("published_businesses").select("area").not("area", "is", null).limit(1000),
  ]);
  if (result.error || cats.error) {
    console.error("public business directory read failed", { code: result.error?.code ?? cats.error?.code });
    return { failed: true as const };
  }
  const featuredIds = [...new Set(((live.data ?? []) as { business_id: string }[]).map((row) => row.business_id))];
  let featured: BusinessSummary[] = [];
  if (!live.error && featuredIds.length) {
    const rows = await db.from("published_businesses").select(SUMMARY_COLUMNS).in("id", featuredIds);
    if (!rows.error) featured = ((rows.data ?? []) as unknown as BusinessSummary[]).sort((a, b) => featuredIds.indexOf(a.id) - featuredIds.indexOf(b.id));
  }
  return {
    failed: false as const,
    businesses: (result.data ?? []) as unknown as BusinessSummary[],
    total: result.count,
    categories: (cats.data ?? []) as Category[],
    featured,
    featuredIds: new Set(featured.map((row) => row.id)),
    areas: directoryAreas((areaRows.data ?? []) as { area: string | null }[]),
  };
}

function directoryAreas(rows: { area: string | null }[]) {
  const byKey = new Map<string, string>();
  for (const row of rows) {
    const label = (row.area ?? "").replace(/\s+/g, " ").trim();
    if (label && label.length <= 100 && !byKey.has(label.toLowerCase())) byKey.set(label.toLowerCase(), label);
  }
  return [...byKey.values()].sort((x, y) => x.localeCompare(y, "en-NG"));
}

export default function BusinessDirectoryPage({ searchParams }: { searchParams: Promise<Search> }) {
  // Keep the skeleton on this listing only; a detail route must decide its 404
  // before any loading boundary can start streaming the response.
  return <Suspense fallback={<DirectoryLoading />}><BusinessDirectory searchParams={searchParams} /></Suspense>;
}

async function BusinessDirectory({ searchParams }: { searchParams: Promise<Search> }) {
  const query = parseDirectoryQuery(await searchParams);
  let data: Awaited<ReturnType<typeof readDirectory>>;
  try { data = await readDirectory(query); } catch { data = { failed: true }; }

  const filtered = Boolean(query.q || query.area || query.category || query.verified || query.open);
  const categories = data.failed ? [] : data.categories;
  const categoryLabel = categories.find((c) => c.slug === query.category)?.label ?? query.category;
  const totalPages = !data.failed && data.total !== null ? Math.max(1, Math.ceil(data.total / DIRECTORY_PAGE_SIZE)) : null;
  const hasNext = !data.failed && (totalPages !== null ? query.page < totalPages : data.businesses.length === DIRECTORY_PAGE_SIZE);
  const chips: Array<{ label: string; href: string }> = [];
  if (query.q) chips.push({ label: `“${query.q}”`, href: directoryHref({ ...query, q: "", page: 1 }) });
  if (query.category) chips.push({ label: categoryLabel, href: directoryHref({ ...query, category: "", page: 1 }) });
  if (query.area) chips.push({ label: `Area: ${query.area}`, href: directoryHref({ ...query, area: "", page: 1 }) });
  if (query.verified) chips.push({ label: "Verified only", href: directoryHref({ ...query, verified: false, page: 1 }) });
  if (query.open) chips.push({ label: "Open now", href: directoryHref({ ...query, open: false, page: 1 }) });
  const showFeatured = !data.failed && data.featured.length > 0 && !filtered && query.page === 1;

  return <div className={`${styles.page} page-full-bleed`}>
    <section className={styles.hero} aria-labelledby="directory-title">
      <div className={styles.container}>
        <DiscoverTabs current="businesses" tone="dark" />
        <h1 id="directory-title">Discover Local Businesses</h1>
        <p className={styles.lede}>Find trusted services, businesses and organisations around Epe.</p>
        <form action="/business-directory" method="get" role="search" aria-label="Search published business listings" className={styles.search}>
          <label htmlFor="directory-q" className="sr-only">Search businesses, services or locations</label>
          <span className={styles.searchIcon} aria-hidden="true"><SearchIcon size={20} /></span>
          <input id="directory-q" name="q" type="search" defaultValue={query.q} maxLength={100} placeholder="Search businesses, services or locations" autoComplete="off" enterKeyHint="search" data-slash-focus />
          {query.category ? <input type="hidden" name="category" value={query.category} /> : null}
          {query.area ? <input type="hidden" name="area" value={query.area} /> : null}
          {query.verified ? <input type="hidden" name="verified" value="1" /> : null}
          {query.open ? <input type="hidden" name="open" value="1" /> : null}
          {query.sort !== "verified" ? <input type="hidden" name="sort" value={query.sort} /> : null}
          {query.q ? <Link className={styles.searchClear} href={directoryHref({ ...query, q: "", page: 1 })} aria-label="Clear search text"><CloseIcon /></Link> : null}
          <button type="submit">Search</button>
        </form>
        <p className={styles.heroFoot}>Every listing is checked by the EPE LAWA desk before it appears. <Link href="/business-directory/submit">List your business <span aria-hidden="true">→</span></Link></p>
      </div>
    </section>

    {categories.length > 0 ? <nav className={styles.categories} aria-label="Business categories">
      <div className={styles.container}>
        <ul className={styles.categoryList}>
          <li><Link href={directoryHref({ ...query, category: "", page: 1 })} aria-current={!query.category ? "page" : undefined}>All</Link></li>
          {categories.map((c) => <li key={c.slug}><Link href={directoryHref({ ...query, category: c.slug, page: 1 })} aria-current={query.category === c.slug ? "page" : undefined}>{c.label}</Link></li>)}
        </ul>
      </div>
    </nav> : null}

    <div className={styles.container}>
      {/* As in the app's Discover: Map AI first, then the sponsored carousel while nothing is filtered. */}
      <div className={styles.discoverTop}>
        <MapAiBanner />
        {!filtered && query.page === 1 ? <Suspense fallback={<AdvertiseCallout />}><SponsorSlot /></Suspense> : null}
      </div>
      {showFeatured && !data.failed ? <section className={styles.section} aria-labelledby="directory-featured">
        <div className={styles.sectionHead}>
          <h2 id="directory-featured">Featured businesses</h2>
          <p>Paid placements, labelled as such and reviewed by the desk.</p>
        </div>
        <ul className={styles.grid}>{data.featured.map((b) => <li key={b.id}><BusinessCard business={b} featured /></li>)}</ul>
      </section> : null}

      <section className={styles.section} aria-labelledby="directory-results">
        <div className={styles.toolbar}>
          <div className={styles.toolbarTitle}>
            <h2 id="directory-results">{filtered ? "Search results" : "All businesses"}</h2>
            {!data.failed && data.total !== null ? <p role="status">{data.total === 1 ? "1 business" : `${data.total} businesses`}{totalPages && totalPages > 1 ? ` · page ${query.page} of ${totalPages}` : ""}</p> : null}
          </div>
          {!data.failed ? <div className={styles.toolbarControls}><DirectorySortSelect query={query} /><DirectoryFilterSheet query={query} areas={data.areas} /></div> : null}
        </div>
        {chips.length ? <ul className={styles.chips} aria-label="Active filters">
          {chips.map((chip) => <li key={chip.label}><Link href={chip.href} aria-label={`Remove filter ${chip.label}`}>{chip.label}<CloseIcon size={14} /></Link></li>)}
          <li><Link className={styles.clearAll} href="/business-directory">Clear all</Link></li>
        </ul> : null}

        {data.failed ? <div className={styles.state} role="alert">
          <h3>We couldn’t load the directory</h3>
          <p>Please try again. Your search has not been lost.</p>
          <Link className="btn-primary" href={directoryHref(query)}>Try again</Link>
        </div> : data.businesses.length === 0 ? <div className={styles.state}>
          <h3>{filtered ? "No businesses found" : query.page > 1 ? "No more businesses" : "No businesses are published yet"}</h3>
          <p>{filtered ? (query.open && !query.q && !query.area && !query.verified && !query.category ? "No listed business is open right now by its published hours. Turn off “Open now” to see them all." : query.category && !query.q && !query.area && !query.verified && !query.open ? `There are no published listings in ${categoryLabel} yet.` : "Try a different search term or remove some filters.") : query.page > 1 ? "You have reached the end of the directory." : "Approved local listings will appear here."}</p>
          <div className={styles.stateActions}>
            {filtered || query.page > 1 ? <Link className="btn-primary" href="/business-directory">{filtered ? "Clear filters" : "Back to the first page"}</Link> : null}
            <Link className="btn-secondary" href="/business-directory/submit">List your business</Link>
          </div>
        </div> : <>
          <div className={styles.listTools}><OpenNowFilter on={query.open} href={directoryHref({ ...query, open: !query.open, page: 1 })} /></div>
          <ul className={styles.grid} id="directory-results">{data.businesses.map((b) => <li key={b.id}><BusinessCard business={b} featured={data.featuredIds.has(b.id)} /></li>)}</ul>
          {query.page > 1 || hasNext ? <nav className={styles.pagination} aria-label="Business directory pages">
            {query.page > 1 ? <Link href={directoryHref({ ...query, page: query.page - 1 })} rel="prev">← Previous</Link> : <span />}
            <span>Page {query.page}{totalPages ? ` of ${totalPages}` : ""}</span>
            {hasNext ? <Link href={directoryHref({ ...query, page: query.page + 1 })} rel="next">Next →</Link> : <span />}
          </nav> : null}
        </>}
      </section>

      <section className={styles.callout} aria-labelledby="directory-own">
        <div>
          <h2 id="directory-own">Run a business in Epe?</h2>
          <p>Send your details and the desk will check them before the listing is published.</p>
        </div>
        <div className={styles.calloutActions}>
          <Link className="btn-primary" href="/business-directory/submit">List your business</Link>
          <Link className="btn-ghost" href="/support">Report incorrect information</Link>
        </div>
      </section>
    </div>
  </div>;
}
