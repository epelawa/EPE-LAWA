/**
 * Stores on the website: types and helpers for the directory and store pages.
 * Data comes from the public database functions stores_list / store_page,
 * which only return live stores (monthly fee paid and confirmed by an admin).
 * Shoppers order from the seller on WhatsApp, by email or by phone and pay the
 * seller directly; EPE LAWA never takes shoppers' money.
 */
export type StoreSort = "recent" | "name" | "products";
export type StoreListItem = {
  business_id: string; slug: string; name: string; area: string | null; logo_key: string | null; about: string | null;
  categories: string[]; whatsapp: string | null; phone: string | null; products: number; from_kobo: number | null; cover_key: string | null;
};
export type StoreProduct = { id: string; name: string; description: string | null; price_kobo: number; stock: number | null; available: boolean; photo_key: string | null; category: string | null; hidden: boolean };
export type StorePage = {
  business_id: string; slug: string; name: string; area: string | null; address: string | null; logo_key: string | null;
  whatsapp: string | null; phone: string | null; email: string | null; about: string | null; categories: string[];
  live: boolean; products: StoreProduct[];
};

export const STORE_SORTS: Array<{ key: StoreSort; label: string }> = [
  { key: "recent", label: "Newest" },
  { key: "name", label: "A–Z" },
  { key: "products", label: "Most products" },
];

export function storeSort(raw: unknown): StoreSort {
  return raw === "name" || raw === "products" ? raw : "recent";
}

export function nairaText(kobo: number): string {
  const naira = Math.max(0, kobo) / 100;
  const whole = Number.isInteger(naira);
  return `₦${naira.toLocaleString("en-NG", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}

export function productOrderText(storeName: string, product: Pick<StoreProduct, "name" | "price_kobo">): string {
  return `Hello ${storeName}, I would like to order: 1 × ${product.name} — ${nairaText(product.price_kobo)}. (Seen on epelawa.com)`;
}

export function whatsappOrderHref(raw: string | null, text: string): string | null {
  let digits = (raw ?? "").replace(/\D/g, "");
  if (/^0\d{10}$/.test(digits)) digits = `234${digits.slice(1)}`;
  if (!/^\d{10,15}$/.test(digits)) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[A-Za-z]{2,}$/;
export function emailOrderHref(raw: string | null, subject: string, body: string): string | null {
  const address = (raw ?? "").trim();
  if (!EMAIL.test(address) || address.length > 200) return null;
  return `mailto:${address}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
