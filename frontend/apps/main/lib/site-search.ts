import "server-only";
import { publicDb } from "./supabase-public";
import { buildOrIlikeContains, buildOrTimestampWindow, isMissingPostgrestSchema } from "./postgrest-search";
import { managedContentAudienceEligible, managedContentPlatformEligible } from "@epelawa/managed-content";

/**
 * Site-wide search shared by the header search dialog (via /api/search).
 * Every bucket reads only published/public collections through the caller's
 * session, so row-level security decides visibility exactly as on the pages
 * that link to the results. Nothing here invents, ranks or pads results.
 */

export const SEARCH_CATEGORIES = ["all", "news", "businesses", "places", "events", "people", "updates"] as const;
export type SearchCategory = (typeof SEARCH_CATEGORIES)[number];
export type SearchHit = { title: string; href: string; subline: string | null };
export type SearchGroup = { key: Exclude<SearchCategory, "all">; label: string; items: SearchHit[] };
export type SearchOutcome = { state: "ok"; query: string; total: number; groups: SearchGroup[] } | { state: "error"; query: string };

export const SEARCH_MIN_LENGTH = 2;
export const SEARCH_MAX_LENGTH = 100;

export function cleanSearchQuery(value: unknown): string {
  const raw = typeof value === "string" ? value : "";
  return raw.trim().slice(0, SEARCH_MAX_LENGTH).replace(/[^\p{L}\p{N} '\u2019-]/gu, " ").replace(/\s+/g, " ").trim();
}

export function parseSearchCategory(value: unknown): SearchCategory {
  return SEARCH_CATEGORIES.includes(value as SearchCategory) ? (value as SearchCategory) : "all";
}

type Row = Record<string, unknown>;
const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
const shortDate = (value: unknown) => typeof value === "string"
  ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" })
  : null;

const LIMITS = { all: 5, single: 12 };

async function searchManagedUpdates(supabase: ReturnType<typeof publicDb>, query: string, limit: number, now: number) {
  const timestamp = new Date(now).toISOString();
  const full = await supabase.from("managed_content").select("slug,title,subtitle,publish_at,expires_at,media_expires_at,platform,audience")
    .eq("kind", "update").eq("status", "published").eq("visibility", "public")
    .lte("publish_at", timestamp)
    .or(buildOrTimestampWindow("expires_at", timestamp))
    .or(buildOrTimestampWindow("media_expires_at", timestamp))
    .or(buildOrIlikeContains(["title", "subtitle"], query))
    .order("publish_at", { ascending: false, nullsFirst: false }).limit(limit);
  if (!full.error || !isMissingPostgrestSchema(full.error)) return full;
  const legacy = await supabase.from("managed_content").select("slug,title,subtitle,publish_at,expires_at,platform,audience")
    .eq("kind", "update").eq("status", "published").eq("visibility", "public")
    .lte("publish_at", timestamp)
    .or(buildOrTimestampWindow("expires_at", timestamp))
    .or(buildOrIlikeContains(["title", "subtitle"], query))
    .order("publish_at", { ascending: false, nullsFirst: false }).limit(limit);
  if (legacy.error && isMissingPostgrestSchema(legacy.error)) return { data: [], error: null };
  return legacy;
}

export async function searchSite(query: string, category: SearchCategory = "all"): Promise<SearchOutcome> {
  if (query.length < SEARCH_MIN_LENGTH) return { state: "ok", query, total: 0, groups: [] };
  const limit = category === "all" ? LIMITS.all : LIMITS.single;
  const now = Date.now();
  const wants = (key: Exclude<SearchCategory, "all">) => category === "all" || category === key;
  try {
    const supabase = publicDb();
    const empty = Promise.resolve({ data: [] as Row[], error: null });
    const [articles, businesses, destinations, events, people, updates] = await Promise.all([
      wants("news") ? supabase.from("published_articles").select("slug,title,summary,published_at,category_label")
        .or(buildOrIlikeContains(["title", "summary"], query))
        .order("published_at", { ascending: false, nullsFirst: false }).limit(limit) : empty,
      wants("businesses") ? supabase.rpc("business_discovery_search", { p_query: query, p_area: "", p_category: "", p_offset: 0 })
        .select("slug,name,category_label,area").limit(limit) : empty,
      wants("places") ? supabase.from("tourism_destinations").select("slug,name,location_label")
        .or(buildOrIlikeContains(["name", "description"], query))
        .order("name", { ascending: true }).limit(limit) : empty,
      wants("events") ? supabase.from("events").select("slug,title,description,venue,category,starts_at,ends_at")
        .eq("status", "published").not("published_at", "is", null)
        .or(buildOrIlikeContains(["title", "description", "venue"], query))
        .order("starts_at", { ascending: false }).limit(100) : empty,
      wants("people") ? supabase.from("published_people").select("slug,full_name,preferred_name,is_verified")
        .or(buildOrIlikeContains(["full_name", "preferred_name"], query))
        .order("full_name", { ascending: true }).limit(limit) : empty,
      wants("updates") ? searchManagedUpdates(supabase, query, limit, now) : empty,
    ]);
    if ([articles, businesses, destinations, events, people, updates].some((result) => Boolean(result.error))) return { state: "error", query };
    const rows = (result: { data: unknown }) => (Array.isArray(result.data) ? result.data : []) as Row[];
    const slugHref = (base: string, row: Row) => `${base}/${encodeURIComponent(String(row.slug ?? ""))}`;
    const groups: SearchGroup[] = [
      { key: "news" as const, label: "News", items: rows(articles).map((row) => ({ title: String(row.title ?? ""), href: slugHref("/news", row), subline: ["Epe Division", shortDate(row.published_at)].filter(Boolean).join(" · ") || null })) },
      { key: "businesses" as const, label: "Businesses", items: rows(businesses).map((row) => ({ title: String(row.name ?? ""), href: slugHref("/business-directory", row), subline: [text(row.category_label), text(row.area)].filter(Boolean).join(" · ") || null })) },
      { key: "places" as const, label: "Places", items: rows(destinations).map((row) => ({ title: String(row.name ?? ""), href: slugHref("/tourism", row), subline: text(row.location_label) })) },
      { key: "events" as const, label: "Events", items: rows(events).filter((row) => {
        const start = Date.parse(String(row.starts_at ?? ""));
        const end = row.ends_at ? Date.parse(String(row.ends_at)) : start + 3 * 60 * 60 * 1000;
        return Number.isFinite(start) && Number.isFinite(end) && end > now && Boolean(row.slug);
      }).slice(0, limit).map((row) => ({ title: String(row.title ?? ""), href: `/events#event-${encodeURIComponent(String(row.slug))}`, subline: [text(row.venue), shortDate(row.starts_at)].filter(Boolean).join(" · ") || null })) },
      { key: "people" as const, label: "People", items: rows(people).map((row) => ({ title: String(row.preferred_name || row.full_name || ""), href: slugHref("/who-is-who", row), subline: row.is_verified ? "Verified profile" : null })) },
      { key: "updates" as const, label: "What’s New", items: rows(updates).filter((row) => {
        const publish = Date.parse(String(row.publish_at ?? ""));
        const expires = row.expires_at ? Date.parse(String(row.expires_at)) : null;
        const mediaExpires = row.media_expires_at ? Date.parse(String(row.media_expires_at)) : null;
        return managedContentPlatformEligible(row.platform, "web") && managedContentAudienceEligible(row.audience, false)
          && Number.isFinite(publish) && publish <= now
          && (expires === null || !Number.isFinite(expires) || expires > now)
          && (mediaExpires === null || !Number.isFinite(mediaExpires) || mediaExpires > now);
      }).map((row) => ({ title: String(row.title ?? ""), href: slugHref("/updates", row), subline: shortDate(row.publish_at) })) },
    ].map((group) => ({ ...group, items: group.items.filter((item) => item.title && !item.href.endsWith("/")) })).filter((group) => group.items.length > 0);
    return { state: "ok", query, total: groups.reduce((sum, group) => sum + group.items.length, 0), groups };
  } catch {
    return { state: "error", query };
  }
}
