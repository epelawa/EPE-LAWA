/**
 * Pure helpers for browsing stores and products (T143): sort and filter a
 * store's products, find its price range, and filter the store directory by
 * category or area. No React or network here, so the rules are unit-tested.
 */
import type { StoreListItem, StoreProduct } from "./api";

export type ProductSort = "featured" | "price_low" | "price_high" | "name" | "newest";

export const PRODUCT_SORTS: ReadonlyArray<{ key: ProductSort; label: string }> = [
  { key: "featured", label: "Featured" },
  { key: "price_low", label: "Price: low to high" },
  { key: "price_high", label: "Price: high to low" },
  { key: "newest", label: "Newest" },
  { key: "name", label: "A–Z" },
];

/** Shoppers can order it right now (not hidden by staff, marked available, not at 0 stock). */
export function inStock(product: Pick<StoreProduct, "available" | "hidden" | "stock">): boolean {
  return product.available && !product.hidden && (product.stock === null || product.stock > 0);
}

/** "Only 3 left" for low stock, so shoppers order before it runs out. */
export function stockNote(product: Pick<StoreProduct, "available" | "hidden" | "stock">): string | null {
  if (!inStock(product)) return "Out of stock";
  if (product.stock !== null && product.stock <= 5) return `Only ${product.stock} left`;
  return null;
}

const fold = (text: string) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

export function filterProducts(
  products: StoreProduct[],
  { category = null, search = "", inStockOnly = false }: { category?: string | null; search?: string; inStockOnly?: boolean } = {},
): StoreProduct[] {
  const words = fold(search).split(/\s+/).filter(Boolean);
  return products.filter((product) => {
    if (category && product.category !== category) return false;
    if (inStockOnly && !inStock(product)) return false;
    if (!words.length) return true;
    const hay = fold(`${product.name} ${product.category ?? ""} ${product.description ?? ""}`);
    return words.every((word) => hay.includes(word));
  });
}

/** Sorts a copy. "Featured" keeps the owner's order, with sold-out items moved to the end. */
export function sortProducts(products: StoreProduct[], sort: ProductSort): StoreProduct[] {
  const list = [...products];
  const byOwner = (a: StoreProduct, b: StoreProduct) => a.sort_order - b.sort_order;
  switch (sort) {
    case "price_low": return list.sort((a, b) => a.price_kobo - b.price_kobo || byOwner(a, b));
    case "price_high": return list.sort((a, b) => b.price_kobo - a.price_kobo || byOwner(a, b));
    case "name": return list.sort((a, b) => a.name.localeCompare(b.name));
    case "newest": return list.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
    default: return list.sort((a, b) => Number(inStock(b)) - Number(inStock(a)) || byOwner(a, b));
  }
}

/** Lowest and highest price among the products shoppers can see, or null when there are none. */
export function priceRange(products: StoreProduct[]): { low: number; high: number } | null {
  const prices = products.filter((p) => !p.hidden).map((p) => p.price_kobo);
  if (!prices.length) return null;
  return { low: Math.min(...prices), high: Math.max(...prices) };
}

/** The store's first product photo, used as its banner when it has no cover of its own. */
export function bannerKey(products: StoreProduct[]): string | null {
  return products.find((p) => p.photo_key && !p.hidden)?.photo_key ?? null;
}

/** Most common categories across the directory, for the quick filter row. */
export function topCategories(stores: StoreListItem[], limit = 12): string[] {
  const counts = new Map<string, { name: string; n: number }>();
  for (const store of stores) {
    for (const raw of store.categories) {
      const name = raw.trim();
      if (!name) continue;
      const key = fold(name);
      const hit = counts.get(key);
      if (hit) hit.n += 1;
      else counts.set(key, { name, n: 1 });
    }
  }
  return [...counts.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).slice(0, limit).map((c) => c.name);
}

export type StoreListSort = "recent" | "name" | "products" | "cheapest";

/** Filters the directory by category (case-insensitive) and sorts "cheapest" on the phone; other sorts come from the server. */
export function arrangeStores(stores: StoreListItem[], { category = null, sort = "recent" }: { category?: string | null; sort?: StoreListSort } = {}): StoreListItem[] {
  const key = category ? fold(category) : null;
  const list = key ? stores.filter((s) => s.categories.some((c) => fold(c) === key)) : [...stores];
  if (sort === "cheapest") list.sort((a, b) => (a.from_kobo ?? Number.MAX_SAFE_INTEGER) - (b.from_kobo ?? Number.MAX_SAFE_INTEGER));
  return list;
}
