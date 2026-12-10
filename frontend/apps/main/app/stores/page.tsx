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
            <input type="search" name="q" defaultValue={q} placeholder="Search stores, products or areas" aria-label="Search stores" maxLength={80} />
            {sort !== "recent" ? <input type="hidden" name="sort" value={sort} /> : null}
          </form>
          <nav className={styles.sorts} aria-label="Sort stores">
            {STORE_SORTS.map((item) => (
              <Link key={item.key} href={hrefFor({ sort: item.key })} className={`${styles.sort} ${sort === item.key ? styles.sortOn : ""}`} aria-current={sort === item.key ? "page" : undefined}>{item.label}</Link>
            ))}
          </nav>
        </header>
        {failed ? (
          <EmptyPanel title="Stores can't load right now" description="Please try again in a moment." />
        ) : !stores.length ? (
          <EmptyPanel
            title={q ? "No stores match that" : "No stores yet"}
            description={q ? "Try another word." : "Own a business listed on EPE LAWA? Open a store from the EPE LAWA app: Account → Your store."}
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
                  </span>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </PageFrame>
  );
}
