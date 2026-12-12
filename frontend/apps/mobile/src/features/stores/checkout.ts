/**
 * Stores checkout — pure helpers (no React Native imports, so they are unit
 * tested). Shoppers never pay inside the app: a basket becomes a prefilled
 * WhatsApp message or email to the seller, who arranges payment and delivery.
 * Store owners pay the monthly store fee to the EPE LAWA admins only, by manual
 * payment (bank transfer) or — when an admin turns them on — WhatsApp or email
 * checkout with the admin. Every fee payment is confirmed by an admin.
 */

export type BasketLine = { id: string; name: string; price_kobo: number; qty: number };
export type FeeMethod = "manual" | "whatsapp" | "email";

export const MAX_QTY = 99;

/** ₦12,500 (whole naira without decimals, kobo when present). */
export function nairaText(kobo: number): string {
  const naira = Math.max(0, kobo) / 100;
  const whole = Number.isInteger(naira);
  return `₦${naira.toLocaleString("en-NG", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}

/** "5,000" / "4,500.50" typed by an owner → kobo, or null when it is not a price. */
export function parseNaira(input: string): number | null {
  const cleaned = input.replace(/[₦,\s]/g, "");
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(cleaned)) return null;
  const kobo = Math.round(Number(cleaned) * 100);
  return kobo >= 0 && kobo <= 1_000_000_000 ? kobo : null;
}

export function basketTotal(lines: BasketLine[]): number {
  return lines.reduce((sum, line) => sum + line.price_kobo * line.qty, 0);
}

export function basketCount(lines: BasketLine[]): number {
  return lines.reduce((sum, line) => sum + line.qty, 0);
}

/** Add one, change a quantity (0 removes it). Quantities stay between 1 and 99. */
export function setQty(lines: BasketLine[], item: Omit<BasketLine, "qty">, qty: number): BasketLine[] {
  const next = Math.max(0, Math.min(MAX_QTY, Math.floor(qty)));
  const exists = lines.some((line) => line.id === item.id);
  if (!next) return lines.filter((line) => line.id !== item.id);
  if (!exists) return [...lines, { ...item, qty: next }];
  return lines.map((line) => (line.id === item.id ? { ...line, qty: next } : line));
}

/** The order the shopper sends to the seller (WhatsApp text or email body). */
export function orderMessage(storeName: string, lines: BasketLine[], note = "", buyerName = ""): string {
  const items = lines.map((line) => `• ${line.qty} × ${line.name} — ${nairaText(line.price_kobo * line.qty)}`);
  return [
    `Hello ${storeName}, I would like to order:`,
    ...items,
    `Total: ${nairaText(basketTotal(lines))}`,
    note.trim() ? `Note: ${note.trim().slice(0, 500)}` : "",
    buyerName.trim() ? `Name: ${buyerName.trim().slice(0, 80)}` : "",
    "(Sent from the EPE LAWA app)",
  ].filter(Boolean).join("\n");
}

/** wa.me link for a Nigerian or international number, or null when it can't be dialled. */
export function whatsappLink(raw: string | null | undefined, text: string): string | null {
  let digits = (raw ?? "").replace(/\D/g, "");
  if (/^0\d{10}$/.test(digits)) digits = `234${digits.slice(1)}`;
  if (!/^\d{10,15}$/.test(digits)) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[A-Za-z]{2,}$/;

/** mailto: link with subject and body, or null for a missing or malformed address. */
export function emailLink(raw: string | null | undefined, subject: string, body: string): string | null {
  const address = (raw ?? "").trim();
  if (!EMAIL.test(address) || address.length > 200) return null;
  return `mailto:${address}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export type BankDetails = { bank?: string; account_name?: string; account_number?: string } | null | undefined;

export function bankLines(bank: BankDetails): string[] {
  if (!bank || !bank.account_number) return [];
  return [bank.bank, bank.account_name, bank.account_number].filter((part): part is string => Boolean(part && part.trim()));
}

/** The store-fee message an owner sends to the admin on WhatsApp or by email. */
export function feeMessage(order: { reference: string; amount_kobo: number; months: number }, storeName: string, payerReference = ""): string {
  return [
    `Hello EPE LAWA, I want to pay for my store "${storeName}".`,
    `Reference: ${order.reference}`,
    `Amount: ${nairaText(order.amount_kobo)} for ${order.months} month${order.months === 1 ? "" : "s"}`,
    payerReference.trim() ? `Transfer reference: ${payerReference.trim().slice(0, 120)}` : "Please tell me how to pay.",
  ].join("\n");
}

export const FEE_METHOD_LABELS: Record<FeeMethod, { title: string; note: string }> = {
  manual: { title: "Manual payment", note: "Pay by bank transfer, then send your transfer reference. An admin confirms it." },
  whatsapp: { title: "WhatsApp checkout", note: "Send your order to the EPE LAWA admin on WhatsApp and pay as they direct." },
  email: { title: "Email checkout", note: "Email your order to the EPE LAWA admin and pay as they direct." },
};

/** Store states, as shown to the owner. */
/** `prices: false` (iPhone under the store policy) words the states without any payment. */
export function storeStatusText(store: { status: string; live: boolean; paid_until: string | null } | null, now = Date.now(), prices = true): { label: string; tone: "success" | "warning" | "danger" | "neutral"; note: string } {
  if (!store) return { label: "No store yet", tone: "neutral", note: "Open a store to list products with prices." };
  if (store.status === "suspended") return { label: "Suspended", tone: "danger", note: "The EPE LAWA team paused this store. Contact support to talk about it." };
  if (store.live && store.paid_until) {
    const days = Math.max(0, Math.ceil((Date.parse(store.paid_until) - now) / 86_400_000));
    return { label: "Live", tone: "success", note: days <= 3 ? `Your store month ends in ${days} day${days === 1 ? "" : "s"}. ${prices ? "Renew to stay open." : "Ask the admin to keep it open."}` : `Open until ${new Date(store.paid_until).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" })}.` };
  }
  if (store.status === "paused" || (store.paid_until && Date.parse(store.paid_until) <= now)) return { label: "Paused", tone: "warning", note: prices ? "Your store month ended. Pay the monthly fee to open it again; your products are kept." : "Your store month ended. Ask the admin to open it again; your products are kept." };
  return { label: "Not live yet", tone: "warning", note: prices ? "Add your products, then pay the monthly fee. Shoppers see your store once an admin confirms the payment." : "Add your products, then ask to go live. Shoppers see your store once an admin switches it on." };
}

/** Server refusal codes → plain words. */
export const STORE_ERRORS: Record<string, string> = {
  not_signed_in: "Sign in to manage your store.",
  not_owner: "Only the owner of this business can do that.",
  business_not_live: "Your business listing must be live before you open a store.",
  no_store: "Open your store first.",
  too_many_categories: "Use up to 20 categories.",
  invalid_name: "Give the product a name (up to 160 characters).",
  invalid_price: "Enter a price in naira, for example 4500.",
  invalid_stock: "Stock can't be below zero.",
  invalid_photo: "That photo could not be used. Choose another.",
  product_limit: "A store can have up to 200 products.",
  store_suspended: "This store is suspended. Contact the EPE LAWA team.",
  invalid_months: "Choose between 1 and 12 months.",
  method_off: "That payment option is switched off right now. Choose another.",
  not_found: "That item changed meanwhile. Pull down to refresh.",
  forbidden: "Your role does not allow this.",
  invalid_fee: "Enter a fee between ₦0 and ₦1,000,000.",
  no_payment_method: "Keep at least one payment option on.",
  invalid_email: "Enter a valid admin email address.",
  admin_whatsapp_missing: "Set the admin WhatsApp number in Paid listings → Settings first.",
  invalid_action: "That action is not available.",
  reason_required: "Give a reason. It is kept in the audit log.",
};
