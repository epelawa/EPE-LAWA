import type { Metadata } from "next";
import Link from "../../components/site-link";
import { EmptyPanel, PageFrame } from "../../components/design-system";
import { publicDb } from "../../lib/supabase-public";
import { publicMediaUrl } from "../../lib/media";
import { pageMetadata } from "../../lib/metadata";
import { STORE_SORTS, nairaText, storeSort, type StoreListItem } from "../../lib/stores";
import styles from "./stores.module.css";

export const metadata: Metadata = pageMetadata({
  title: "Stores",
  description: "Shop from businesses across Epe Division. See products and prices, then order straight from the seller on WhatsApp, by email or by phone.",
  path: "/stores",
});

type Props = { searchParams: Promise<{ q?: string; sort?: string }> };

export default async function StoresPage({ searchParams }: Props) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 80) : "";
  const sort = storeSort(params.sort);
  let stores: StoreListItem[] = [];
  let failed = false;
  try {
    const { data, error } = await publicDb().rpc("stores_list", { p_search: q || null, p_sort: sort, p_limit: 100 });
    if (error) failed = true;
    else stores = (data as StoreListItem[] | null) ?? [];
  } catch {
    failed = true;
  }
  const hrefFor = (next: { q?: string; sort?: string }) => {
    const query = new URLSearchParams();
    const nq = next.q ?? q;
    const ns = next.sort ?? sort;
    if (nq) query.set("q", nq);
    if (ns !== "recent") query.set("sort", ns);
    const text = query.toString();
    return text ? `/stores?${text}` : "/stores";
  };

  return (
    <PageFrame className={styles.page}>
      <div className={styles.container}>
        <header className={styles.intro}>
          <p className={styles.kicker}>Stores</p>
          <h1 className={styles.title}>Shop from Epe businesses</h1>
          <p className={styles.lede}>See products and prices from local businesses, then order straight from the seller on WhatsApp, by email or by phone. You pay the seller directly.</p>
          <form className={styles.search} action="/stores" method="get" role="search">
            <label htmlFor="stores-q" className="sr-only">Search stores</label>
            <span className={styles.searchIcon} aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg></span>
            <input id="stores-q" type="search" name="q" defaultValue={q} placeholder="Search stores, products or areas" maxLength={80} autoComplete="off" enterKeyHint="search" />
            {q ? <Link className={styles.searchClear} href={hrefFor({ q: "" })} aria-label="Clear search">×</Link> : null}
            {sort !== "recent" ? <input type="hidden" name="sort" value={sort} /> : null}
            <button type="submit">Search</button>
          </form>
          <ol className={styles.howTo} aria-label="How ordering works">
            <li><strong>Browse</strong> products and prices from Epe sellers</li>
            <li><strong>Message the seller</strong> on WhatsApp, by email or phone</li>
            <li><strong>Pay the seller</strong> and agree delivery with them</li>
          </ol>
          <div className={styles.toolbar}>
          {!failed ? <p className={styles.count} role="status">{q ? `${stores.length === 1 ? "1 store matches" : `${stores.length} stores match`} “${q}”` : stores.length === 1 ? "1 store" : `${stores.length} stores`}</p> : <span />}
          <nav className={styles.sorts} aria-label="Sort stores">
            {STORE_SORTS.map((item) => (
              <Link key={item.key} href={hrefFor({ sort: item.key })} className={`${styles.sort} ${sort === item.key ? styles.sortOn : ""}`} aria-current={sort === item.key ? "page" : undefined}>{item.label}</Link>
            ))}
          </nav>
          </div>
        </header>
        {failed ? (
          <EmptyPanel title="Stores can't load right now" description="Please try again in a moment. Nothing you searched for has been lost." actions={<Link href={hrefFor({})} className={styles.action}>Try again</Link>} />
        ) : !stores.length ? (
          <EmptyPanel
            title={q ? "No stores match that" : "No stores yet"}
            description={q ? "Try another word, a product such as “fish” or “phone”, or an area such as Itoikin." : "Own a business listed on EPE LAWA? Open a store from the EPE LAWA app: Account → Your store."}
            actions={<Link href={q ? "/stores" : "/get-the-app"} className={styles.action}>{q ? "Clear search" : "Get the app"}</Link>}
          />
        ) : (
          <div className={styles.grid}>
            {stores.map((store) => {
              const cover = publicMediaUrl(store.cover_key) ?? publicMediaUrl(store.logo_key);
              return (
                <Link key={store.business_id} href={`/stores/${encodeURIComponent(store.slug)}`} className={styles.storeCard}>
                  {cover ? <img src={cover} alt="" className={styles.thumb} loading="lazy" width={84} height={84} /> : <span className={`${styles.thumb} ${styles.thumbEmpty}`} aria-hidden="true">{store.name.slice(0, 1).toUpperCase()}</span>}
                  <span className={styles.cardText}>
                    <h2>{store.name}</h2>
                    <span className={styles.muted}>{[store.area, `${store.products} product${store.products === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}</span>
                    {store.from_kobo !== null ? <span className={styles.price}>From {nairaText(store.from_kobo)}</span> : null}
                    {store.categories?.length ? <span className={styles.cardCats}>{store.categories.slice(0, 2).join(" · ")}</span> : null}
                    <span className={styles.cardCta} aria-hidden="true">View store <span>→</span></span>
                  </span>
                </Link>
              );
            })}
          </div>
        )}
        <section className={styles.ten} aria-labelledby="stores-ten">
          <h2 id="stores-ten">10 things you can do in stores</h2>
          <ol className={styles.howTo} aria-label="Ten things you can do in stores">
            <li><strong>Browse</strong> every store in Epe Division with photos and starting prices</li>
            <li><strong>Search</strong> for a shop or a product, like “fish” or “generator”</li>
            <li><strong>Sort</strong> stores by Newest, A–Z or Most products</li>
            <li><strong>Open a store</strong> for its full products, price range and categories</li>
            <li><strong>Search inside</strong> a store and sort its products by the lowest price</li>
            <li><strong>Check availability</strong> with “In stock” filters and “Only N left” badges</li>
            <li><strong>Message the seller</strong> on WhatsApp, by email or by phone</li>
            <li><strong>Share</strong> a store with anyone on WhatsApp or anywhere else</li>
            <li><strong>Check out</strong> with the seller in two easy steps</li>
            <li><strong>Open your own store</strong> from the app: Me → Your store</li>
          </ol>
        </section>
        <section className={styles.sell} aria-labelledby="stores-sell">
          <div>
            <h2 id="stores-sell">Sell from your business listing</h2>
            <p>Businesses in the EPE LAWA directory can open a store in the app and add products with photos and prices.</p>
          </div>
          <div className={styles.sellActions}>
            <Link href="/get-the-app" className={`${styles.action} ${styles.actionPrimary}`}>Get the app</Link>
            <Link href="/business-directory/submit" className={styles.action}>List your business first</Link>
          </div>
        </section>
      </div>
    </PageFrame>
  );
}
