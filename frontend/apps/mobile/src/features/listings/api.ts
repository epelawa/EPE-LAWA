/**
 * Listings: plans, quotes, orders and photos for owners; the review bundle,
 * pricing panel, payments and Plan Manager for staff. Every rule lives in the
 * database (listing_* / staff_listing_* RPCs); these are thin typed calls.
 */
import * as ImagePicker from "expo-image-picker";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { siteRequest } from "../../lib/http";
import { run, rows, supabase } from "../../lib/supabase";
import { AppError } from "../../lib/errors";
import { adminAction, AdminError, staffRpc } from "../admin/api";
import { clockSkew } from "./format";

export type Plan = { id: string; name: string; description: string | null; duration_hours: number; price_kobo: number; badge: "featured" | "popular" | null; category_id: string | null; town: string | null; is_active: boolean; sort_order: number };
export type Addon = { id: string; name: string; description: string | null; price_kobo: number; is_active: boolean };
export type Promo = { id: string; code: string; percent_off: number | null; amount_off_kobo: number | null; max_uses: number | null; used_count: number; starts_at: string | null; ends_at: string | null; is_active: boolean };
export type Quote = { ok: boolean; list_kobo?: number; discount_kobo?: number; total_kobo?: number; addons_kobo?: number; promo?: string | null; message?: string | null; plan?: { id: string; name: string; duration_hours: number; price_kobo: number } };
export type ListingSettings = { whatsapp: string; bank: { bank?: string; account_name?: string; account_number?: string }; note: string };
export type Order = {
  id: string; reference: string; business_id: string; owner_user_id: string | null; kind: "new" | "renewal"; plan_id: string | null;
  plan_snapshot: { name?: string; duration_hours?: number; price_kobo?: number }; addons: Array<{ id: string; name: string; price_kobo: number }>;
  duration_hours: number | null; custom_request: string | null; list_price_kobo: number; discount_kobo: number; promo_code: string | null;
  agreed_price_kobo: number | null; amount_paid_kobo: number; status: string; start_mode: "on_approval" | "scheduled";
  requested_start_at: string | null; starts_at: string | null; ends_at: string | null; owner_viewed_at: string | null; admin_notes: string | null;
  created_at: string; due_kobo?: number;
};
export type Payment = { id: string; order_id: string; amount_kobo: number; method: string; reference: string | null; proof_key: string | null; note: string | null; receipt_no: string; created_at: string };

export function dueKobo(order: Pick<Order, "agreed_price_kobo" | "list_price_kobo" | "discount_kobo"> & { due_kobo?: number }): number {
  if (typeof order.due_kobo === "number") return order.due_kobo;
  return order.agreed_price_kobo ?? Math.max(0, order.list_price_kobo - order.discount_kobo);
}

// ---------- public / owner ----------

export async function fetchPlans(): Promise<Plan[]> {
  return rows<Plan>("listing_plans", supabase().from("listing_plans").select("*").eq("is_active", true).order("sort_order").limit(50));
}

export async function fetchAddons(): Promise<Addon[]> {
  return rows<Addon>("listing_addons", supabase().from("listing_addons").select("*").eq("is_active", true).order("sort_order").limit(30));
}

export async function fetchQuote(planId: string, promo: string, addons: string[]): Promise<Quote> {
  const data = await run<Quote>("listing_quote", supabase().rpc("listing_quote", { p_plan_id: planId, p_promo: promo.trim() || null, p_addons: addons }));
  return data ?? { ok: false };
}

/** Admin WhatsApp number and bank details come from Admin Settings, never from the app bundle. */
export async function fetchListingSettings(): Promise<ListingSettings> {
  const list = await rows<{ key: string; value: unknown }>("app_settings", supabase().from("app_settings").select("key,value").in("key", ["listing.admin_whatsapp", "listing.bank", "listing.payment_note"]).limit(10));
  const get = (key: string) => list.find((row) => row.key === key)?.value;
  const bank = get("listing.bank");
  return {
    whatsapp: typeof get("listing.admin_whatsapp") === "string" ? (get("listing.admin_whatsapp") as string) : "",
    bank: bank && typeof bank === "object" && !Array.isArray(bank) ? (bank as ListingSettings["bank"]) : {},
    note: typeof get("listing.payment_note") === "string" ? (get("listing.payment_note") as string) : "",
  };
}

/** Server clock offset (server − phone), so countdowns follow the server's WAT time. */
export async function fetchClockSkew(): Promise<number> {
  try {
    const data = await run<{ now?: string }>("server_time", supabase().rpc("server_time"));
    return clockSkew(data?.now ?? null);
  } catch {
    return 0;
  }
}

export async function fetchMyOrders(): Promise<Array<Order & { business: { name: string; slug: string; status: string } | null }>> {
  return rows("listing_orders_mine", supabase().from("listing_orders").select("*,business:businesses(name,slug,status)").order("created_at", { ascending: false }).limit(100));
}

export async function fetchOrder(id: string): Promise<(Order & { business: { name: string; slug: string; status: string } | null; payments: Payment[] }) | null> {
  return run("listing_order", supabase().from("listing_orders").select("*,business:businesses(name,slug,status),payments:listing_order_payments(*)").eq("id", id).maybeSingle());
}

export async function renewListing(businessId: string, planId: string | null, promo: string, custom: string): Promise<{ id: string; reference: string; total_kobo: number }> {
  const { data, error } = await supabase().rpc("member_listing_renew", { p_business_id: businessId, p_plan_id: planId, p_promo: promo.trim() || null, p_custom: custom.trim() || null });
  if (error) throw new AppError("invalid", "listing_renew", { serverMessage: error.message === "renewal_pending" ? "A renewal is already waiting. Finish it with the admin on WhatsApp." : "The renewal could not be started. Try again." });
  return data as { id: string; reference: string; total_kobo: number };
}

export async function reportPhoto(photoId: string, reason: string, details: string): Promise<void> {
  const { error } = await supabase().rpc("member_photo_report", { p_photo_id: photoId, p_reason: reason, p_details: details.trim() || null });
  if (error) throw new AppError("invalid", "photo_report", { serverMessage: error.message === "not_authenticated" ? "Sign in to report a photo." : "The report could not be sent. Try again." });
}

// ---------- photos on the phone ----------

export type DraftPhoto = { key: string; uri: string; width: number; height: number; bytes: number | null; mime: string | null };
export const MAX_PHOTOS = 10;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);

/** Pick up to `room` photos. Returns the accepted ones and a sentence about any that were skipped. */
export async function pickListingPhotos(room: number): Promise<{ photos: DraftPhoto[]; skipped: string | null }> {
  if (room <= 0) return { photos: [], skipped: "A listing can have up to 10 photos." };
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) throw new AppError("forbidden", "photo_pick", { serverMessage: "Allow photo access in Settings to add pictures." });
  const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1, allowsMultipleSelection: true, selectionLimit: room, orderedSelection: true });
  if (picked.canceled) return { photos: [], skipped: null };
  const photos: DraftPhoto[] = [];
  let wrongType = 0;
  let tooBig = 0;
  for (const asset of picked.assets ?? []) {
    const mime = asset.mimeType?.toLowerCase() ?? null;
    const ext = asset.uri.split("?")[0]?.split(".").pop()?.toLowerCase() ?? "";
    if ((mime && !TYPES.has(mime)) || (!mime && !["jpg", "jpeg", "png", "webp"].includes(ext))) { wrongType += 1; continue; }
    if (typeof asset.fileSize === "number" && asset.fileSize > MAX_PHOTO_BYTES) { tooBig += 1; continue; }
    photos.push({ key: `${asset.assetId ?? asset.uri}-${Date.now()}-${photos.length}`, uri: asset.uri, width: asset.width, height: asset.height, bytes: asset.fileSize ?? null, mime });
  }
  const notes = [wrongType ? `${wrongType} not JPG, PNG or WebP` : "", tooBig ? `${tooBig} larger than 5 MB` : ""].filter(Boolean);
  return { photos: photos.slice(0, room), skipped: notes.length ? `Skipped ${notes.join(" and ")}.` : null };
}

/** Shrinks a photo for upload: longest side 1600 px, JPEG ~75 % (usually 150–600 KB). */
export async function compressPhoto(photo: Pick<DraftPhoto, "uri" | "width" | "height">, maxSide = 1600, quality = 0.75): Promise<string> {
  const longest = Math.max(photo.width || 0, photo.height || 0);
  const resize = longest > maxSide ? [{ resize: (photo.width >= photo.height ? { width: maxSide } : { height: maxSide }) }] : [];
  const small = await manipulateAsync(photo.uri, resize, { compress: quality, format: SaveFormat.JPEG, base64: true });
  if (!small.base64) throw new AppError("invalid", "photo_compress", { serverMessage: "A photo could not be read. Remove it and try another." });
  return `data:image/jpeg;base64,${small.base64}`;
}

/** Uploads the listing's photos one by one (cover first). Reports progress; returns how many failed. */
export async function uploadListingPhotos(businessId: string, token: string | null, accessToken: string | null, photos: DraftPhoto[], coverKey: string | null, onProgress?: (done: number, total: number) => void): Promise<number> {
  let failed = 0;
  for (let index = 0; index < photos.length; index += 1) {
    const photo = photos[index]!;
    try {
      const data = await compressPhoto(photo);
      const result = await siteRequest<{ ok?: boolean }>("/api/mobile/business/photo", {
        method: "POST", accessToken: accessToken ?? undefined, timeoutMs: 45_000, retries: 1, source: "listing_photo",
        body: { businessId, token, data, sort: index, cover: coverKey ? photo.key === coverKey : index === 0 },
      });
      if (!result.ok || !result.data?.ok) failed += 1;
    } catch {
      failed += 1;
    }
    onProgress?.(index + 1, photos.length);
  }
  return failed;
}

// ---------- staff ----------

export type ReviewBundle = {
  server_now: string;
  business: Record<string, unknown> & { id: string; name: string; status: string; created_at: string; phone: string | null; whatsapp: string | null; email: string | null; website: string | null; description: string | null; area: string | null; address: string | null; landmark: string | null; hours: Record<string, string> | null; latitude: number | null; longitude: number | null; logo_key: string | null; category: string | null; verified: boolean; review_note: string | null; slug: string };
  owner: { user_id: string | null; name: string | null; handle?: string | null; avatar_key?: string | null; email: string | null; phone: string | null; created_at?: string; email_verified?: boolean; profile_verified?: boolean; previous_listings: number; banned?: boolean; guest?: boolean };
  photos: Array<{ id: string; image_key: string | null; status: "pending" | "approved" | "rejected"; is_cover: boolean; sort_order: number; alt: string; reports: number }>;
  order: Order | null;
  orders: Array<{ id: string; reference: string; status: string; kind: string; created_at: string; ends_at: string | null; due_kobo: number; paid_kobo: number }>;
  payments: Payment[];
  events: Array<{ kind: string; from: string | null; to: string | null; note: string | null; metadata: Record<string, unknown>; at: string; actor: string | null }>;
  duplicates: Array<{ id: string; name: string; status: string; phone: string | null; match: "phone" | "name" }>;
};

export const reviewBundle = (businessId: string) => staffRpc<ReviewBundle>("staff_business_review_bundle", { p_business_id: businessId });
export const markOwnerViewed = (businessId: string) => staffRpc<string>("staff_listing_owner_viewed", { p_business_id: businessId });
export const reviewDecision = (businessId: string, decision: "approve" | "changes" | "reject", note: string, overrideReason: string | null) =>
  staffRpc<{ order_status: string | null }>("staff_listing_review", { p_business_id: businessId, p_decision: decision, p_note: note, p_override_reason: overrideReason });
export const setPhoto = (photoId: string, action: "approve" | "reject" | "delete" | "cover") => staffRpc("staff_business_photo_set", { p_photo_id: photoId, p_action: action });
export const updateOrder = (orderId: string, patch: Record<string, unknown>, reason: string | null) => staffRpc<Order>("staff_listing_order_update", { p_order_id: orderId, p_patch: patch, p_reason: reason });
export const recordPayment = (orderId: string, amountKobo: number, method: string, reference: string, proofKey: string | null, note: string) =>
  staffRpc<{ receipt_no: string; paid_kobo: number; due_kobo: number; status: string }>("staff_listing_payment_record", { p_order_id: orderId, p_amount_kobo: amountKobo, p_method: method, p_reference: reference || null, p_proof_key: proofKey, p_note: note || null });
export const adjustOrder = (orderId: string, action: "pause" | "resume" | "extend" | "shorten", hours: number, reason: string) =>
  staffRpc<Order>("staff_listing_order_adjust", { p_order_id: orderId, p_action: action, p_hours: hours, p_reason: reason });
export const activateOrder = (orderId: string, overrideReason: string | null) => staffRpc<Order>("staff_listing_activate", { p_order_id: orderId, p_override_reason: overrideReason });
export type OrderRow = { id: string; reference: string; status: string; kind: string; created_at: string; starts_at: string | null; ends_at: string | null; paid_kobo: number; due_kobo: number; plan_name: string | null; custom_request: string | null; business_id: string; business_name: string; business_status: string; area: string | null };
export const staffOrders = (status: string, search: string) => staffRpc<OrderRow[]>("staff_listing_orders", { p_status: status || null, p_search: search || null, p_limit: 200 });
export type Revenue = { total_kobo: number; payments: number; outstanding_kobo: number; live: number; by_day: Array<{ day: string; kobo: number }>; by_method: Record<string, number>; by_plan: Record<string, number>; rows: Array<{ receipt: string; at: string; amount_kobo: number; method: string; reference: string | null; order: string; business: string; plan: string | null }> };
export const staffRevenue = (from: string, to: string) => staffRpc<Revenue>("staff_listing_revenue", { p_from: from, p_to: to });
export const saveCatalog = (kind: "plan" | "addon" | "promo", row: Record<string, unknown>) => staffRpc<string>("staff_listing_catalog_save", { p_kind: kind, p_row: row });
export const saveSetting = (key: "listing.admin_whatsapp" | "listing.bank" | "listing.payment_note", value: unknown) => staffRpc("staff_setting_set", { p_key: key, p_value: value });

/** Staff: compress and store one image (payment proof, Itan Ilu Mi picture). Returns the media key. */
export async function storeStaffImage(photo: Pick<DraftPhoto, "uri" | "width" | "height">, folder: "payments" | "itan", name = "image"): Promise<string> {
  const data = await compressPhoto(photo, 1600, 0.78);
  const result = await adminAction<{ ok: boolean; key?: string; message?: string }>("media.store", { data, folder, name }, 45_000);
  if (!result.ok || !result.key) throw new AdminError(result.message ?? "The image could not be stored.");
  return result.key;
}
