import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "../../../components/site-link";
import { PageFrame } from "../../../components/design-system";
import { failCachedRender } from "../../../lib/cached-render";
import { publicDb } from "../../../lib/supabase-public";
import { publicMediaUrl } from "../../../lib/media";
import { pageMetadata } from "../../../lib/metadata";
import { directionsHref, telHref } from "../../../lib/business-directory";
import { emailOrderHref, nairaText, productOrderText, whatsappOrderHref, type StorePage } from "../../../lib/stores";
import ShareListingButton from "../../business-directory/[slug]/share-button";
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
  const directions = store.address ? directionsHref(store.address, store.area) : null;
  const hello = whatsappOrderHref(store.whatsapp, `Hello ${store.name}, I found your store on epelawa.com.`);
  const prices = products.map((p) => p.price_kobo).filter((n) => Number.isFinite(n) && n > 0);
  const priceRange = prices.length ? (Math.min(...prices) === Math.max(...prices) ? nairaText(prices[0]) : `${nairaText(Math.min(...prices))} – ${nairaText(Math.max(...prices))}`) : "";
  const inStock = products.filter((p) => p.available).length;
  // Category chips jump to the first product of each category (the seller’s own order is kept).
  const categories = [...new Set(products.map((p) => p.category).filter((c): c is string => Boolean(c)))];
  const firstOfCategory = new Map<string, string>();
  for (const product of products) if (product.category && !firstOfCategory.has(product.category)) firstOfCategory.set(product.category, product.id);
  const categorySlug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "other";

  return (
    <PageFrame className={styles.page}>
      <div className={styles.container}>
        <nav className={styles.breadcrumb} aria-label="Breadcrumb"><Link href="/stores">Stores</Link><span aria-hidden="true">/</span><span aria-current="page">{store.name}</span></nav>
        <header className={styles.identity}>
          {logo ? <img src={logo} alt="" className={styles.logo} width={72} height={72} /> : null}
          <div>
            <h1 className={styles.title}>{store.name}</h1>
            {store.area ? <p className={styles.muted}>{store.area}</p> : null}
            {products.length ? <p className={styles.storeStats}>{products.length === 1 ? "1 product" : `${products.length} products`}{priceRange ? ` · ${priceRange}` : ""}{inStock < products.length ? ` · ${inStock} in stock` : ""}</p> : null}
          </div>
        </header>
        {store.about ? <p className={styles.about}>{store.about}</p> : null}
        <div className={styles.actions}>
          {hello ? <a href={hello} className={`${styles.action} ${styles.actionPrimary}`} target="_blank" rel="noopener noreferrer">WhatsApp the seller</a> : null}
          {tel ? <a href={tel} className={styles.action}>Call</a> : null}
          {directions ? <a href={directions} className={styles.action} target="_blank" rel="noopener noreferrer">Get directions<span className="sr-only"> (opens Google Maps)</span></a> : null}
          <Link href={`/business-directory/${encodeURIComponent(store.slug)}`} className={styles.action}>Business profile</Link>
          <ShareListingButton name={store.name} path={`/stores/${encodeURIComponent(store.slug)}`} />
        </div>
        <p className={styles.note}>You pay the seller directly and agree on delivery with them. For a basket with several items, use the EPE LAWA app. <Link href="/get-the-app">Get the app</Link></p>

        <div className={styles.productsHead}>
          <h2>Products</h2>
          {categories.length > 1 ? <nav className={styles.productCats} aria-label="Product categories">{categories.map((category) => <a key={category} href={`#cat-${categorySlug(category)}`}>{category}</a>)}</nav> : null}
        </div>
        {!products.length ? <p className={styles.muted}>No products yet. Check back soon.</p> : (
          <div className={styles.products}>
            {products.map((product) => {
              const photo = publicMediaUrl(product.photo_key);
              const text = productOrderText(store.name, product);
              const wa = whatsappOrderHref(store.whatsapp, text);
              const mail = wa ? null : emailOrderHref(store.email, `Order from EPE LAWA — ${store.name}`, text);
              return (
                <article key={product.id} className={styles.product} id={product.category && firstOfCategory.get(product.category) === product.id ? `cat-${categorySlug(product.category)}` : undefined} data-available={product.available ? undefined : "false"}>
                  {photo ? <img src={photo} alt={product.name} className={styles.productPhoto} loading="lazy" /> : <div className={`${styles.productPhoto} ${styles.productPhotoEmpty}`} aria-hidden="true"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" /><path d="M3 6h18M16 10a4 4 0 0 1-8 0" /></svg></div>}
                  <div className={styles.productBody}>
                    <h3>{product.name}</h3>
                    <p className={styles.price}>{nairaText(product.price_kobo)}</p>
                    {product.category ? <p className={styles.muted}>{product.category}</p> : null}
                    {product.description ? <p className={styles.muted}>{product.description.length > 160 ? `${product.description.slice(0, 157)}…` : product.description}</p> : null}
                    {product.available && typeof product.stock === "number" && product.stock > 0 && product.stock <= 5 ? <p className={styles.stockLow}>Only {product.stock} left</p> : null}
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

        <section className={styles.ten} aria-labelledby="store-page-ten">
          <h2 id="store-page-ten">On this store page</h2>
          <ol className={styles.howTo} aria-label="Ten things you can do on a store page">
            <li><strong>Read the store&apos;s own story</strong> — what it sells and where it is</li>
            <li><strong>See the price range</strong> across everything it offers, before you ask</li>
            <li><strong>Jump to a category</strong> with the chips above the products</li>
            <li><strong>Check availability</strong> — &quot;In stock&quot; counts and &quot;Out of stock&quot; badges</li>
            <li><strong>Order a single product</strong> with its own ready-made WhatsApp message</li>
            <li><strong>WhatsApp the seller</strong> — &quot;I found your store on epelawa.com&quot; starts the chat</li>
            <li><strong>Call or email</strong> when a product has no WhatsApp order</li>
            <li><strong>Get directions</strong> to the store&apos;s area</li>
            <li><strong>Share the store</strong> with anyone on WhatsApp or anywhere else</li>
            <li><strong>Open your own store</strong> from the app: Me → Your store</li>
          </ol>
        </section>
      </div>
    </PageFrame>
  );
}
