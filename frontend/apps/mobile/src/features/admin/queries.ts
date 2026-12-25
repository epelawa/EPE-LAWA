/**
 * Admin dashboard counts. Each is one head-only count (no rows downloaded) and is
 * asked only when the person's role covers that section; RLS answers the rest.
 */
import { supabase } from "../../lib/supabase";
import { can, type Capabilities } from "./mode";
import { AdminError, refusal } from "./api";

export type AdminCounts = {
  chatReports: number | null;
  appeals: number | null;
  support: number | null;
  corrections: number | null;
  mapSuggestions: number | null;
  businesses: number | null;
  reviews: number | null;
  claims: number | null;
};

export type OnAir = { id: string; title: string; status: "ready" | "live" | "paused"; started_at: string | null } | null;

export const ADMIN_KEY = ["admin"] as const;

async function count(query: PromiseLike<{ count: number | null; error: unknown }>): Promise<number | null> {
  try {
    const { count: total, error } = await query;
    return error ? null : total ?? 0;
  } catch {
    return null;
  }
}

export async function fetchCounts(capabilities: Capabilities): Promise<AdminCounts> {
  const db = supabase();
  const head = { count: "exact" as const, head: true };
  const moderation = can(capabilities, "moderation.review");
  const business = can(capabilities, "business.review");
  const skip = Promise.resolve(null);
  const [chatReports, appeals, support, corrections, mapSuggestions, businesses, reviews, claims] = await Promise.all([
    moderation ? (async () => {
      const { data, error } = await db.rpc("staff_chat_overview");
      const open = (data as { stats?: { open_reports?: number } } | null)?.stats?.open_reports;
      return error || typeof open !== "number" ? null : open;
    })().catch(() => null) : skip,
    moderation ? count(db.from("moderation_appeals").select("id", head).eq("status", "open")) : skip,
    moderation ? (async () => {
      const { data, error } = await db.rpc("staff_support_list", { p_status: "attention" });
      if (error || !Array.isArray(data)) return null;
      return data.length;
    })().catch(() => null) : skip,
    can(capabilities, "article.review") ? count(db.from("article_correction_reports").select("id", head).eq("status", "open")) : skip,
    can(capabilities, "map.review") ? count(db.from("map_correction_submissions").select("id", head).eq("status", "pending")) : skip,
    business ? count(db.from("businesses").select("id", head).in("status", ["submitted", "reviewing"]).is("deleted_at", null)) : skip,
    business ? count(db.from("business_reviews").select("id", head).eq("state", "pending").is("deleted_at", null)) : skip,
    business ? count(db.from("business_claims").select("id", head).eq("status", "open")) : skip,
  ]);
  return { chatReports, appeals, support, corrections, mapSuggestions, businesses, reviews, claims };
}

export async function fetchOnAir(): Promise<OnAir> {
  const { data, error } = await supabase().from("live_broadcasts").select("id,title,status,started_at").in("status", ["ready", "live", "paused"]).order("created_at", { ascending: false }).limit(3);
  if (error || !Array.isArray(data)) return null;
  const list = data as Array<NonNullable<OnAir>>;
  return list.find((row) => row.status === "live" || row.status === "paused") ?? list[0] ?? null;
}

export type StaffRole = { id: string; name: string; description: string | null };

/** The preset and custom staff roles, for "Make staff" and "Change role". */
export async function fetchStaffRoles(): Promise<StaffRole[]> {
  const { data, error } = await supabase().from("staff_roles").select("id,name,description").order("name").limit(100);
  if (error) throw new AdminError(refusal(error));
  const rows = (data ?? []) as StaffRole[];
  // Full access first, then the limited roles alphabetically.
  return [...rows].sort((a, b) => (a.name === "Super admin" ? -1 : b.name === "Super admin" ? 1 : a.name.localeCompare(b.name)));
}

/** Plain words for the database's refusals when changing someone's role or deleting them. */
export function roleChangeError(message: string | undefined): string {
  switch (message) {
    case "role_management_forbidden":
    case "forbidden":
      return "Only the owner can change roles or delete accounts.";
    case "self_assignment_forbidden":
      return "You cannot change your own role.";
    case "primary_admin_immutable":
      return "The owner accounts cannot be changed.";
    case "member_not_verified":
      return "This person has not confirmed their email yet. Ask them to confirm it first.";
    case "role_not_found":
      return "That role no longer exists. Pull down to refresh.";
    case "staff_profile_required":
      return "This person is not staff any more.";
    case "member_delete_forbidden":
      return "This account is protected, was already deleted, or changed since the list loaded. Refresh and try again.";
    case "member_not_found":
      return "This account was already deleted or changed. Refresh the member list and try again.";
    default:
      return "That did not save. Check your connection and try again.";
  }
}
