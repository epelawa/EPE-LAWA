import ItanDocumentLibrary from "../../components/itan-document-library";
import type { Metadata } from "next";
import Link from "../../components/site-link";
import { publicDb } from "../../lib/supabase-public";
import EpePhoto from "../../components/epe-photo";
import { PageFrame, PageIntro, Panel, SectionHeading, EmptyPanel, Notice, StatusBadge } from "../../components/design-system";
import ContributeForm from "./contribute-form";
import { publicMediaUrl } from "../../lib/media";
import { FilterIcon, SearchIcon } from "../../components/icons";
import { buildOrIlikeContains } from "../../lib/postgrest-search";

export const metadata: Metadata = {
  title: "Itan Ilu Mi",
  description: "Read approved, source-backed community history and contribute an account for private review.",
  alternates: { canonical: "/itan-ilu-mi" },
};

type RecordRow = { id: string; title: string; account: string; published_at: string; community: string | null; category: string; family_name: string | null; lineage_description: string | null; image_key: string | null; image_alt: string | null };
type SourceRow = { id: string; record_id: string; citation: string; source_url: string | null };
const categories = ["community-history", "family-lineage", "cultural-practice", "place-history", "oral-history", "other"] as const;
const categoryLabels: Record<string, string> = { "community-history": "Community history", "family-lineage": "Family / house lineage", "cultural-practice": "Cultural practice", "place-history": "Place history", "oral-history": "Oral history", other: "Other" };

const PAGE_SIZE = 10;
/** Accounts longer than this open behind "Read the full account" so the archive stays scannable. */
const LONG_ACCOUNT = 900;
const publishedDate = new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeZone: "Africa/Lagos" });
function categoryHref(next: string, query: string): string {
  const search = new URLSearchParams();
  if (query) search.set("q", query);
  if (next) search.set("category", next);
  const suffix = search.toString();
  return suffix ? `/itan-ilu-mi?${suffix}#archive` : "/itan-ilu-mi#archive";
}

export default async function ItanIluMiPage({ searchParams }: { searchParams: Promise<{ contribution?: string; q?: string; category?: string; page?: string }> }) {
  const params = await searchParams;
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 120) : "";
  const category = categories.includes(params.category as typeof categories[number]) ? params.category : "";
  const page = typeof params.page === "string" && /^\d{1,4}$/.test(params.page) ? Math.min(Math.max(Number(params.page), 1), 1000) : 1;
  const offset = (page - 1) * PAGE_SIZE;
  function pageHref(next: number) {
    const search = new URLSearchParams();
    if (query) search.set("q", query);
    if (category) search.set("category", category);
    if (next > 1) search.set("page", String(next));
    const suffix = search.toString();
    return suffix ? `/itan-ilu-mi?${suffix}#archive` : "/itan-ilu-mi#archive";
  }
  let hasNext = false;
  let records: RecordRow[] = [];
  let sources: SourceRow[] = [];
  let failed = false;
  try {
    const supabase = publicDb();
    let recordQuery = supabase.from("history_records").select("id,title,account,published_at,community,category,family_name,lineage_description,image_key,image_alt");
    const safeQuery = query.replace(/[^\p{L}\p{N} '-]/gu, " ").trim();
    if (safeQuery) recordQuery = recordQuery.or(buildOrIlikeContains(["family_name", "community"], safeQuery));
    if (category) recordQuery = recordQuery.eq("category", category);
    const recordsResult = await recordQuery.order("published_at", { ascending: false }).order("id", { ascending: false }).range(offset, offset + PAGE_SIZE);
    if (recordsResult.error) {
      console.error("history public read failed", { code: recordsResult.error.code });
      failed = true;
    } else {
      const results = (recordsResult.data ?? []) as RecordRow[];
      hasNext = results.length > PAGE_SIZE;
      records = results.slice(0, PAGE_SIZE);
      if (records.length) {
        const sourceResult = await supabase.from("history_record_sources").select("id,record_id,citation,source_url").in("record_id", records.map((record) => record.id)).limit(200);
        if (sourceResult.error) { console.error("history source read failed", { code: sourceResult.error.code }); failed = true; }
        else sources = (sourceResult.data ?? []) as SourceRow[];
      }
    }
  } catch { failed = true; }

  return <PageFrame className="ui-stack">
    {/* Long-form opening: one full-bleed photograph of the town, then the archive. */}
    <section className="itan-opening" aria-hidden="true">
      <EpePhoto slug="07-epe-boy-building-a-canoe-jpg" sizes="100vw" eager className="itan-opening__photo" />
    </section>
    <PageIntro kicker="Community history" title="Ìtàn Ilú Mi — My Community History" description="The stories of our towns, written down by the people who know them: how a quarter got its name, who built the first market, what the elders remember. Every account is checked with the contributor before it is published." meta={<span>Verified accounts · Private submissions</span>} actions={<><Link className="btn-primary" href="#contribute">Share a local history</Link><Link className="btn-secondary" href="#archive">Read the archive</Link></>} />

    <form method="get" action="/itan-ilu-mi#archive" className="ui-toolbar filter-panel filter-panel--compact" role="search" aria-label="Search published records">
      <div className="filter-panel__heading"><span className="filter-panel__icon" aria-hidden="true"><FilterIcon/></span><div><h2 className="filter-panel__title">Search the archive</h2></div></div>
      <div className="ui-field ui-field--wide"><label className="label sr-only" htmlFor="history-search">Family name or community</label><div className="filter-panel__control"><SearchIcon className="filter-panel__input-icon"/><input className="input" id="history-search" name="q" maxLength={120} defaultValue={query} placeholder="Family name or community" autoComplete="off" enterKeyHint="search" aria-describedby="history-search-hint" />{query ? <Link href={categoryHref(category ?? "", "")} className="itan-clear" aria-label="Clear search">×</Link> : null}</div><p className="sr-only" id="history-search-hint">Searches family names and community names.</p></div>
      <div className="ui-field"><label className="label sr-only" htmlFor="history-filter">Category</label><select className="input" id="history-filter" name="category" defaultValue={category}><option value="">All categories</option>{categories.map((item) => <option key={item} value={item}>{categoryLabels[item]}</option>)}</select></div>
      <div className="ui-actions"><button className="btn-primary" type="submit"><SearchIcon size={16}/>Search<span className="sr-only"> published records</span></button>{query || category ? <Link className="btn-secondary" href="/itan-ilu-mi">Clear</Link> : null}</div>
    </form>

    <nav className="itan-cats" aria-label="History categories">
      <Link href={categoryHref("", query)} aria-current={!category ? "page" : undefined}>All</Link>
      {categories.map((item) => <Link key={item} href={categoryHref(item, query)} aria-current={category === item ? "page" : undefined}>{categoryLabels[item]}</Link>)}
    </nav>
    <ItanDocumentLibrary />
    <div id="archive" className="itan-anchor" />
    {failed ? <EmptyPanel title="History records could not be loaded" description="Please try again later. No archive content is shown while records or source notes cannot be verified." actions={<Link href={pageHref(page)} className="btn-secondary">Try again</Link>} /> : records.length === 0 ? <EmptyPanel title={page > 1 ? "No records on this page" : query || category ? "No published records match" : "No approved history records yet"} description={query || category ? "Nothing matches that search yet. Try another word or clear the filter." : "The first accounts are being checked with their contributors. Yours could be one of them."} actions={query || category ? <><Link href="/itan-ilu-mi#archive" className="btn-secondary">Clear the search</Link><Link href="#contribute" className="btn-primary">Write this history</Link></> : page > 1 ? <Link href={pageHref(1)} className="btn-secondary">Back to the first page</Link> : <Link href="#contribute" className="btn-primary">Share a local history</Link>} /> : <section className="ui-stack" aria-labelledby="archive-heading">
      <SectionHeading title="Published accounts" description={<>Checked with their contributors and credited to them. <span role="status">{page > 1 || hasNext ? `Accounts ${offset + 1}–${offset + records.length}` : `${records.length} ${records.length === 1 ? "account" : "accounts"}`}{category ? ` in ${categoryLabels[category]}` : ""}{query ? ` matching “${query}”` : ""}.</span></>} id="archive-heading" />
      <ol className="ui-list ui-stack-sm">{records.map((record, index) => {
        const recordSources = sources.filter((source) => source.record_id === record.id);
        const long = record.account.length > LONG_ACCOUNT;
        return <li className="ui-card ui-stack-sm itan-record" key={record.id} id={`record-${record.id}`}>
          <div className="ui-row"><StatusBadge>{categoryLabels[record.category] ?? "Community history"}</StatusBadge><span className="ui-meta">{record.community ? record.community : null}{record.family_name ? `${record.community ? " · " : ""}${record.family_name} family` : null}</span><span className="ui-number" aria-label={`Record ${offset + index + 1}`}>{String(offset + index + 1).padStart(2, "0")}</span></div>
          <h3 className="ui-item-title">{record.title}</h3>
          {publicMediaUrl(record.image_key) ? <figure className="ui-stack-sm" style={{ margin: 0 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="itan-record__photo" src={publicMediaUrl(record.image_key) ?? undefined} alt={record.image_alt ?? ""} loading="lazy" decoding="async" />
            {record.image_alt ? <figcaption className="ui-meta">{record.image_alt}</figcaption> : null}
          </figure> : null}
          {long ? <details className="itan-record__more"><summary><span className="ui-prose"><span className="whitespace-pre-wrap itan-record__preview">{record.account.slice(0, LONG_ACCOUNT).trimEnd()}…</span></span><span className="itan-record__toggle">Read the full account</span></summary><div className="ui-prose"><p className="whitespace-pre-wrap">{record.account}</p></div></details> : <div className="ui-prose"><p className="whitespace-pre-wrap">{record.account}</p></div>}
          {record.lineage_description ? <div className="ui-subtle ui-card"><h4 className="ui-item-title">Lineage context</h4><p className="ui-prose whitespace-pre-wrap">{record.lineage_description}</p></div> : null}
          <p className="ui-meta itan-record__foot"><span>Published <time dateTime={record.published_at}>{publishedDate.format(new Date(record.published_at))}</time></span><Link className="ui-text-link" href={`/itan-ilu-mi/correction?record=${encodeURIComponent(record.title)}`}>Request a correction</Link></p>
          <div className="ui-divider" />
          <div className="ui-stack-sm"><h4 className="ui-item-title">Sources{recordSources.length ? ` (${recordSources.length})` : ""}</h4>{recordSources.length ? <ul className="ui-list ui-stack-sm">{recordSources.map((source) => <li className="ui-meta" key={source.id}>{source.source_url ? <a className="ui-text-link" href={source.source_url} target="_blank" rel="noopener noreferrer">{source.citation}</a> : source.citation}</li>)}</ul> : <p className="ui-muted">Source citation is not available for display.</p>}</div>
        </li>;
      })}</ol>
    </section>}

    {!failed && (page > 1 || hasNext) ? <nav className="ui-actions" aria-label="History pagination">
      {page > 1 ? <Link className="btn-secondary" href={pageHref(page - 1)} rel="prev">Previous page</Link> : null}
      <span className="ui-meta">Page {page}</span>
      {hasNext && page < 1000 ? <Link className="btn-secondary" href={pageHref(page + 1)} rel="next">Next page</Link> : null}
    </nav> : null}

    <section id="contribute" className="ui-stack" aria-labelledby="contribute-heading">
      <SectionHeading title="Contribute an account" description="Anyone can contribute — signing in is optional. Submissions, photos and evidence stay private until staff review and verify them. Please identify the source and publication rights, and never submit another person’s private contact details." id="contribute-heading" />
      <ol className="itan-steps" aria-label="How a contribution is published">
        <li><strong>You write it down</strong><span>Your account, where it comes from and who told it.</span></li>
        <li><strong>We check it with you</strong><span>An editor reads it privately and may ask questions.</span></li>
        <li><strong>It joins the archive</strong><span>Published with credit, and open to corrections.</span></li>
      </ol>
      <Notice tone="neutral">You can attach one photograph (a document, place, object or family picture). Video is not accepted. Photos are reviewed privately and published only if staff approve them with the record.</Notice>
      <Panel>
        <ContributeForm />
      </Panel>
    </section>
  </PageFrame>;
}
