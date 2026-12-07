/**
 * Fix a rejected business listing and send it back for review. Shared by the
 * website (Your businesses) and the app (/api/mobile/business/resubmit) so both
 * check exactly what a new submission checks; the database function
 * member_business_resubmit checks ownership, status and limits again.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export const RESUBMIT_FIELDS = ["name", "category_id", "description", "area", "address", "landmark", "phone", "whatsapp", "email", "website"] as const;
export type ResubmitField = (typeof RESUBMIT_FIELDS)[number];
export type ResubmitInput = { businessId: string } & Record<ResubmitField, string>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PHONE = /^\+?[0-9][0-9 ()-]{6,19}$/;

export function readResubmit(get: (key: string) => unknown): { ok: true; value: ResubmitInput } | { ok: false; message: string } {
  const text = (key: string) => { const raw = get(key); return typeof raw === "string" ? raw.trim() : ""; };
  const value = { businessId: text("business_id") } as ResubmitInput;
  for (const key of RESUBMIT_FIELDS) value[key] = text(key);
  if (!UUID.test(value.businessId)) return { ok: false, message: "That listing could not be found. Refresh and try again." };
  if (!UUID.test(value.category_id)) return { ok: false, message: "Choose a category from the list." };
  if (value.name.length < 2 || value.name.length > 160 || value.description.length > 4000 || value.area.length > 160 || value.address.length > 300
    || value.landmark.length > 200 || value.phone.length > 24 || value.whatsapp.length > 24 || value.email.length > 254 || value.website.length > 2048) {
    return { ok: false, message: "Check the listing fields and their length limits." };
  }
  if ((value.phone && !PHONE.test(value.phone)) || (value.whatsapp && !PHONE.test(value.whatsapp))) return { ok: false, message: "Enter a valid phone number." };
  if (value.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value.email)) return { ok: false, message: "Enter a valid email address." };
  if (value.website) {
    try { if (new URL(value.website).protocol !== "https:") return { ok: false, message: "Website must use a valid HTTPS address." }; }
    catch { return { ok: false, message: "Website must use a valid HTTPS address." }; }
  }
  return { ok: true, value };
}

export function resubmitErrorText(message: string | undefined): string {
  if (message === "not_business_owner") return "Only the member who submitted this listing can change it.";
  if (message === "business_not_rejected") return "This listing is already waiting for review or published.";
  if (message === "business_not_editable") return "This listing can’t be changed right now.";
  if (message === "business_category_invalid") return "Choose a category from the list.";
  if (message === "business_fields_invalid") return "Check the listing fields and their length limits.";
  if (message === "member_not_active") return "Your account cannot submit listings right now.";
  return "Your listing could not be sent. Please try again in a moment.";
}

/** Runs with the member's own session (the function checks auth.uid() owns the listing). */
export async function resubmitBusiness(db: SupabaseClient, input: ResubmitInput): Promise<{ ok: boolean; message: string }> {
  const { data, error } = await db.rpc("member_business_update", {
    p_business_id: input.businessId, p_name: input.name, p_category_id: input.category_id, p_description: input.description,
    p_area: input.area, p_address: input.address, p_landmark: input.landmark, p_phone: input.phone,
    p_whatsapp: input.whatsapp, p_email: input.email, p_website: input.website,
  });
  if (error) return { ok: false, message: resubmitErrorText(error.message) };
  // Edits to an approved listing are approved automatically and go live at once.
  if (data === "live") return { ok: true, message: "Saved. Your changes are live now." };
  if (data === "review") return { ok: true, message: "Sent again. Our team will review your listing and let you know." };
  return { ok: true, message: "Saved. Your listing is still waiting for review with the new details." };
}
