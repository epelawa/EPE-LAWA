/**
 * Admin dashboard counts. Each is one head-only count (no rows downloaded) and is
 * asked only when the person's role covers that section; RLS answers the rest.
 */
import { supabase } from "../../lib/supabase";
import { can, type Capabilities } from "./mode";

export type AdminCounts = {
  forumReports: number | null;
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
  const [forumReports, appeals, support, corrections, mapSuggestions, businesses, reviews, claims] = await Promise.all([
    moderation ? count(db.from("forum_reports").select("id", head).eq("state", "open")) : skip,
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
  return { forumReports, appeals, support, corrections, mapSuggestions, businesses, reviews, claims };
}

export async function fetchOnAir(): Promise<OnAir> {
  const { data, error } = await supabase().from("live_broadcasts").select("id,title,status,started_at").in("status", ["ready", "live", "paused"]).order("created_at", { ascending: false }).limit(3);
  if (error || !Array.isArray(data)) return null;
  const list = data as Array<NonNullable<OnAir>>;
  return list.find((row) => row.status === "live" || row.status === "paused") ?? list[0] ?? null;
}
