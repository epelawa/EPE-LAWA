/**
 * "Your businesses": the member's own listings with their review status and,
 * when one was declined, the reviewer's note and an edit-and-send-again form.
 * The list is the member_my_businesses() RPC; the resubmit goes through
 * /api/mobile/business/resubmit (the website re-checks everything).
 */
import { siteRequest } from "../../lib/http";
import { AppError } from "../../lib/errors";
import { rows, supabase } from "../../lib/supabase";
import { emptyDraft, validateDraft, type BusinessDraft } from "./submit";

export type MyBusiness = {
  id: string;
  slug: string | null;
  name: string;
  status: string;
  review_note: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string | null;
  category_id: string | null;
  description: string | null;
  area: string | null;
  address: string | null;
  landmark: string | null;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  website: string | null;
};

export const RESUBMIT_KEYS = ["name", "category_id", "description", "area", "address", "landmark", "phone", "whatsapp", "email", "website"] as const;
export type ResubmitKey = (typeof RESUBMIT_KEYS)[number];
export type ResubmitDraft = Record<ResubmitKey, string>;

export function statusLabel(status: string): { label: string; tone: "success" | "warning" | "danger" | "neutral" } {
  switch (status) {
    case "published": return { label: "Live", tone: "success" };
    case "submitted": case "pending": case "in_review": return { label: "Waiting for review", tone: "warning" };
    case "rejected": return { label: "Needs changes", tone: "danger" };
    case "archived": return { label: "Archived", tone: "neutral" };
    default: return { label: status.replaceAll("_", " "), tone: "neutral" };
  }
}

export async function fetchMyBusinesses(): Promise<MyBusiness[]> {
  return rows<MyBusiness>("member_my_businesses", supabase().rpc("member_my_businesses"));
}

export function draftFrom(business: MyBusiness): ResubmitDraft {
  return Object.fromEntries(RESUBMIT_KEYS.map((key) => [key, business[key] ?? ""])) as ResubmitDraft;
}

/** Same limits as the first submission (hours and the logo are not part of a resubmit). */
export function validateResubmit(draft: ResubmitDraft): Partial<Record<ResubmitKey, string>> {
  const full: BusinessDraft = { ...emptyDraft(), ...draft };
  const errors = validateDraft(full, false);
  const out: Partial<Record<ResubmitKey, string>> = {};
  for (const key of RESUBMIT_KEYS) if (errors[key]) out[key] = errors[key];
  return out;
}

export async function resubmitBusiness(businessId: string, draft: ResubmitDraft, accessToken: string): Promise<string> {
  const body: Record<string, string> = { business_id: businessId };
  for (const key of RESUBMIT_KEYS) body[key] = draft[key].trim();
  const result = await siteRequest<{ ok?: boolean; message?: string }>("/api/mobile/business/resubmit", {
    method: "POST",
    accessToken,
    timeoutMs: 30_000,
    source: "business_resubmit",
    body,
  });
  if (!result.ok || !result.data?.ok) {
    throw new AppError(result.status === 429 ? "rate_limited" : "invalid", "business_resubmit", {
      serverMessage: result.data?.message ?? "Your changes could not be sent. Check your connection and try again.",
    });
  }
  return result.data.message ?? "Sent again. Our team will review your listing.";
}
