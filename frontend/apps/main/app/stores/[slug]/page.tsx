import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "../../../components/site-link";
import { PageFrame } from "../../../components/design-system";
import { failCachedRender } from "../../../lib/cached-render";
import { publicDb } from "../../../lib/supabase-public";
import { publicMediaUrl } from "../../../lib/media";
import { pageMetadata } from "../../../lib/metadata";
import { telHref } from "../../../lib/business-directory";
import { emailOrderHref, nairaText, productOrderText, whatsappOrderHref, type StorePage } from "../../../lib/stores";
import styles from "../stores.module.css";

type Props = { params: Promise<{ slug: string }> };

// Cached briefly: prices and stock change during the day.
export const revalidate = 300;
export async function generateStaticParams() { return []; }

const SLUG = /^[a-z0-9-]{1,120}$/i;

async function loadStore(slug: string): Promise<StorePage | null> {
  if (!SLUG.test(slug)) return null;
  try {
    const { data, error } = await publicDb().rpc("store_page", { p_slug: slug });
    if (error) {
      failCachedRender("store page");
      return null;
    }
    const store = data as StorePage | null;
    return store && store.live ? store : null;
  } catch (error) {
    if (error instanceof Error && error.message === "store page unavailable") throw error;
    failCachedRender("store page");
    return null;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const store = await loadStore(slug);
  if (!store) return { title: "Store", robots: { index: false } };
  const summary = (store.about ?? "").replace(/\s+/g, " ").trim();
  const description = summary ? (summary.length > 158 ? `${summary.slice(0, 155).trimEnd()}…` : summary) : `${store.name}${store.area ? ` in ${store.area}` : ""}: products and prices on EPE LAWA.`;
  const base = pageMetadata({ title: `${store.name} — Store`, description, path: `/stores/${encodeURIComponent(slug)}` });
  const image = publicMediaUrl(store.products.find((p) => p.photo_key)?.photo_key) ?? publicMediaUrl(store.logo_key);
  return image ? { ...base, openGraph: { ...base.openGraph, images: [{ url: image, alt: store.name }] } } : base;
}

export default async function StorePageView({ params }: Props) {
  const { slug } = await params;
  const store = await loadStore(slug);
  if (!store) notFound();
  const products = store.products.filter((p) => !p.hidden);
  const logo = publicMediaUrl(store.logo_key);
  const tel = telHref(store.phone);
  const hello = whatsappOrderHref(store.whatsapp, `Hello ${store.name}, I found your store on epelawa.com.`);

  return (
    <PageFrame className={styles.page}>
      <div className={styles.container}>
        <nav className={styles.muted} aria-label="Breadcrumb"><Link href="/stores">Stores</Link> / {store.name}</nav>
        <header className={styles.identity}>
          {logo ? <img src={logo} alt="" className={styles.logo} width={72} height={72} /> : null}
          <div>
            <h1 className={styles.title}>{store.name}</h1>
            {store.area ? <p className={styles.muted}>{store.area}</p> : null}
          </div>
        </header>
        {store.about ? <p className={styles.about}>{store.about}</p> : null}
        <div className={styles.actions}>
          {hello ? <a href={hello} className={`${styles.action} ${styles.actionPrimary}`} target="_blank" rel="noopener noreferrer">WhatsApp the seller</a> : null}
          {tel ? <a href={tel} className={styles.action}>Call</a> : null}
          <Link href={`/business-directory/${encodeURIComponent(store.slug)}`} className={styles.action}>Business profile</Link>
        </div>
        <p className={styles.note}>You pay the seller directly and agree on delivery with them. For a basket with several items, use the EPE LAWA app. <Link href="/get-the-app">Get the app</Link></p>

        {!products.length ? <p className={styles.muted}>No products yet. Check back soon.</p> : (
          <div className={styles.products}>
            {products.map((product) => {
              const photo = publicMediaUrl(product.photo_key);
              const text = productOrderText(store.name, product);
              const wa = whatsappOrderHref(store.whatsapp, text);
              const mail = wa ? null : emailOrderHref(store.email, `Order from EPE LAWA — ${store.name}`, text);
              return (
                <article key={product.id} className={styles.product}>
                  {photo ? <img src={photo} alt={product.name} className={styles.productPhoto} loading="lazy" /> : <div className={styles.productPhoto} aria-hidden="true" />}
                  <div className={styles.productBody}>
                    <h3>{product.name}</h3>
                    <p className={styles.price}>{nairaText(product.price_kobo)}</p>
                    {product.category ? <p className={styles.muted}>{product.category}</p> : null}
                    {product.description ? <p className={styles.muted}>{product.description.length > 160 ? `${product.description.slice(0, 157)}…` : product.description}</p> : null}
                    {!product.available ? <span className={styles.badge}>Out of stock</span> : wa ? (
                      <a href={wa} className={styles.order} target="_blank" rel="noopener noreferrer">Order on WhatsApp</a>
                    ) : mail ? (
                      <a href={mail} className={styles.order}>Order by email</a>
                    ) : tel ? <a href={tel} className={styles.order}>Call to order</a> : null}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </PageFrame>
  );
}
