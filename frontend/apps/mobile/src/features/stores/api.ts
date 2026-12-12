/**
 * Stores: the public directory and store pages, the owner's store tools and
 * the admin desk. Every rule (who may edit, prices, the monthly fee, which
 * payment options are on, pausing at month end) lives in the database
 * (store_* / staff_store_* functions); these are thin typed calls that turn
 * the server's refusal codes into plain words.
 */
import { siteRequest } from "../../lib/http";
import { supabase } from "../../lib/supabase";
import { AppError, fromSupabase } from "../../lib/errors";
import { useAuth } from "../../stores/auth";
import { compressPhoto, pickListingPhotos } from "../listings/api";
import { STORE_ERRORS, type BankDetails, type FeeMethod } from "./checkout";

export type StoreProduct = {
  id: string; name: string; description: string | null; price_kobo: number; stock: number | null;
  available: boolean; is_available: boolean; photo_key: string | null; category: string | null;
  sort_order: number; hidden: boolean; updated_at: string;
};
export type StoreListItem = {
  business_id: string; slug: string; name: string; area: string | null; logo_key: string | null; about: string | null;
  categories: string[]; whatsapp: string | null; phone: string | null; products: number; from_kobo: number | null; cover_key: string | null;
};
export type StorePage = {
  business_id: string; slug: string; name: string; area: string | null; address: string | null; logo_key: string | null;
  whatsapp: string | null; phone: string | null; email: string | null; about: string | null; categories: string[];
  status: string; live: boolean; mine: boolean; products: StoreProduct[];
};
export type MyStoreState = { status: string; paid_until: string | null; live: boolean; about: string | null; categories: string[]; suspended_reason: string | null };
export type PendingFee = { id: string; reference: string; amount_kobo: number; months: number; method: FeeMethod; payer_reference: string | null; created_at: string };
export type MyBusinessStore = { business_id: string; slug: string; name: string; logo_key: string | null; store: MyStoreState | null; products: number; pending: PendingFee | null };
export type StoreConfig = {
  fee_kobo: number; manual: boolean; whatsapp: boolean; email: boolean; note: string;
  bank_details: BankDetails; admin_whatsapp: string | null; admin_email: string;
};
export type FeeOrder = PendingFee & { bank_details: BankDetails; admin_whatsapp: string | null; admin_email: string; note: string };
export type StoreSort = "recent" | "name" | "products";

export type StaffStoreOverview = {
  config: StoreConfig;
  pending: Array<PendingFee & { business_id: string; business: string }>;
  stores: Array<{ business_id: string; slug: string; name: string; status: string; paid_until: string | null; live: boolean; suspended_reason: string | null; products: number; hidden: number }>;
  revenue_kobo: number;
};

/** Calls a store function; a known refusal code becomes a readable message. */
export async function storeRpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  let result: { data: unknown; error: { message?: string; code?: string; details?: string } | null; status?: number };
  try {
    result = await supabase().rpc(name, args);
  } catch (error) {
    throw fromSupabase({ message: error instanceof Error ? `${error.name} ${error.message}` : String(error) }, name);
  }
  if (result.error) {
    const code = (result.error.message ?? "").trim();
    const known = STORE_ERRORS[code];
    if (known) throw new AppError(result.error.code === "42501" ? "forbidden" : "invalid", name, { code, serverMessage: known });
    throw fromSupabase(result.error, name, result.status);
  }
  return result.data as T;
}

// ---------- public ----------
export const fetchStores = (search: string, sort: StoreSort) => storeRpc<StoreListItem[]>("stores_list", { p_search: search.trim() || null, p_sort: sort, p_limit: 100 }).then((list) => list ?? []);
export const fetchStore = (slug: string) => storeRpc<StorePage | null>("store_page", { p_slug: slug });
export const fetchStoreConfig = () => storeRpc<StoreConfig>("store_config");

// ---------- owners ----------
export const fetchMyStores = () => storeRpc<MyBusinessStore[]>("store_mine").then((list) => list ?? []);
export const openStore = (businessId: string) => storeRpc<null>("store_open", { p_business: businessId });
export const updateStore = (businessId: string, about: string, categories: string[]) => storeRpc<null>("store_update", { p_business: businessId, p_about: about, p_categories: categories });
export type ProductDraft = { name: string; description: string; price_kobo: number; stock: number | null; category: string; is_available: boolean; photo_key: string | null; sort_order?: number };
export const saveProduct = (businessId: string, productId: string | null, draft: ProductDraft) =>
  storeRpc<StoreProduct>("store_product_save", { p_business: businessId, p_product: productId, p_row: { ...draft, stock: draft.stock === null ? "" : draft.stock } });
export const deleteProduct = (productId: string) => storeRpc<null>("store_product_delete", { p_product: productId });
/** What a full store delete removed (paid fee orders are kept as the payment record). */
export type StoreDeleteResult = { products_deleted: number; products_hidden: number; orders_deleted: number };
/** Owner: delete the whole store — products, unpaid fee orders and the store page. The business stays. */
export const deleteStore = (businessId: string) => storeRpc<StoreDeleteResult>("store_delete", { p_business: businessId });
export const createFeeOrder = (businessId: string, months: number, method: FeeMethod) => storeRpc<FeeOrder>("store_order_create", { p_business: businessId, p_months: months, p_method: method });
export const sendPaidNote = (orderId: string, payerReference: string) => storeRpc<null>("store_order_paid_note", { p_order: orderId, p_payer_reference: payerReference });

/** Pick one photo, compress it and store it for this business's store. Returns the media key, or null if cancelled. */
export async function pickAndUploadProductPhoto(businessId: string): Promise<string | null> {
  const { photos, skipped } = await pickListingPhotos(1);
  if (!photos.length) {
    if (skipped) throw new AppError("invalid", "store_photo", { serverMessage: skipped });
    return null;
  }
  const data = await compressPhoto(photos[0]!, 1280, 0.75);
  const accessToken = useAuth.getState().session?.access_token;
  const result = await siteRequest<{ ok?: boolean; key?: string; error?: string }>("/api/mobile/store/photo", {
    method: "POST", accessToken: accessToken ?? undefined, timeoutMs: 45_000, retries: 1, source: "store_photo", body: { businessId, data },
  });
  if (!result.ok || !result.data?.ok || !result.data.key) {
    throw new AppError("invalid", "store_photo", { serverMessage: result.data?.error ?? "The photo could not be saved. Try again." });
  }
  return result.data.key;
}

// ---------- staff ----------
export const staffStoreOverview = () => storeRpc<StaffStoreOverview>("staff_store_overview");
export const staffSaveStoreConfig = (feeKobo: number, manual: boolean, whatsapp: boolean, email: boolean, adminEmail: string, note: string) =>
  storeRpc<StoreConfig>("staff_store_config_set", { p_fee_kobo: feeKobo, p_manual: manual, p_whatsapp: whatsapp, p_email: email, p_admin_email: adminEmail, p_note: note });
export const staffDecideFee = (orderId: string, confirm: boolean) => storeRpc<unknown>("staff_store_order_decide", { p_order: orderId, p_confirm: confirm });
export const staffStoreAction = (businessId: string, action: "suspend" | "resume" | "add_month", reason: string | null) =>
  storeRpc<null>("staff_store_set", { p_business: businessId, p_action: action, p_reason: reason });
/** Stores admin: delete any store completely; the reason goes into the audit log. */
export const staffDeleteStore = (businessId: string, reason: string) => storeRpc<StoreDeleteResult>("staff_store_delete", { p_business: businessId, p_reason: reason });
export const staffHideProduct = (productId: string, hidden: boolean) => storeRpc<null>("staff_store_product_hide", { p_product: productId, p_hidden: hidden });
