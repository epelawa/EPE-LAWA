import { publicDb } from "./supabase-public";
import { publishedNewsCover } from "./published-news-cover";
import { loadEngagementMap } from "./article-engagement";

export type StoryCover = {
  src: string;
  alt: string;
};

export type LatestStory = {
  slug: string;
  title: string;
  engagement: { views: number; comments: number; readMinutes: number } | null;
  summary: string | null;
  publishedAt: string | null;
  category: string | null;
  authorName: string | null;
  cover: StoryCover | null;
  breakingUntil: string | null;
};

type PublishedStoryRow = {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  published_at: string | null;
  is_breaking: boolean;
  breaking_until: string | null;
  category_label: string | null;
  author_name: string | null;
  cover_url: string | null;
  cover_alt: string | null;
};

export type PublicListResult<T> =
  | { state: "ok"; items: T[] }
  | { state: "error"; items: [] };

function creditedCover(row: PublishedStoryRow): StoryCover | null {
  const cover = publishedNewsCover(row);
  return cover ? { src: cover.url, alt: cover.alt } : null;
}

/** Read only the verified public article projection; errors never masquerade as an empty newsroom. */
export async function getLatestStories(limit = 3): Promise<PublicListResult<LatestStory>> {
  try {
    const supabase = publicDb();
    const count = Math.max(0, Math.min(Math.trunc(limit), 20));
    if (!count) return { state: "ok", items: [] };
    const columns = "id,slug,title,summary,published_at,is_breaking,breaking_until,category_label,author_name,cover_url,cover_alt";
    const latest = await supabase.from("published_articles").select(columns)
      .order("published_at", { ascending: false, nullsFirst: false }).order("slug", { ascending: true }).limit(count);
    if (latest.error) {
      console.error("homepage published_articles read failed", { code: latest.error.code });
      return { state: "error", items: [] };
    }
    const rows = (latest.data ?? []) as PublishedStoryRow[];
    const engagement = await loadEngagementMap(supabase, rows.map((row) => row.id));
    return {
      state: "ok",
      items: rows.map((row) => ({
        engagement: engagement.get(row.id) ?? null,
        slug: row.slug,
        title: row.title,
        summary: row.summary,
        publishedAt: row.published_at,
        category: row.category_label,
        authorName: typeof row.author_name === "string" ? row.author_name.trim() || null : null,
        cover: creditedCover(row),
        breakingUntil: row.is_breaking ? row.breaking_until : null,
      })),
    };
  } catch {
    return { state: "error", items: [] };
  }
}

export type HomeBreakingStory = { slug: string; title: string; published_at: string | null; breaking_until: string | null };
/** Breaking stories are independent of the latest-three list and may be older. */
export async function getHomeBreakingStories(now: number): Promise<PublicListResult<HomeBreakingStory>> {
  try {
    const supabase = publicDb();
    const result = await supabase.from("published_articles").select("slug,title,published_at,breaking_until")
      .eq("is_breaking", true).gt("breaking_until", new Date(now).toISOString())
      .order("published_at", { ascending:false, nullsFirst:false }).order("slug", {ascending:true}).limit(20);
    if (result.error) { console.error("homepage breaking news read failed", {code:result.error.code}); return {state:"error",items:[]}; }
    return {state:"ok",items:(result.data ?? []) as HomeBreakingStory[]};
  } catch { return {state:"error",items:[]}; }
}

/* ---- Front-page sections beyond the newsroom. Each read fails soft to an empty list. ---- */

export type HomeBusiness = { slug: string; name: string; category: string | null; area: string | null; verified: boolean; logoKey: string | null; hours: Record<string, unknown> | null };
export type HomeStore = { slug: string; name: string; area: string | null; logoKey: string | null; coverKey: string | null; products: number; fromKobo: number | null };
export type HomePlace = { slug: string; name: string; summary: string; location: string | null };
export type HomeEvent = { slug: string; title: string; venue: string | null; startsAt: string; category: string | null };

/** Verified listings first, then the newest. */
export async function getHomeBusinesses(limit = 3): Promise<HomeBusiness[]> {
  try {
    const { data, error } = await publicDb().from("published_businesses")
      .select("slug,name,category_label,area,is_verified,logo_key,hours")
      .order("is_verified", { ascending: false }).order("published_at", { ascending: false, nullsFirst: false }).limit(limit);
    if (error) return [];
    return (data ?? []).map((row) => ({ slug: row.slug, name: row.name, category: row.category_label ?? null, area: row.area ?? null, verified: Boolean(row.is_verified), logoKey: row.logo_key ?? null, hours: (row.hours as Record<string, unknown> | null) ?? null }));
  } catch { return []; }
}

/** Newest open stores for the homepage "Shop local" band; empty when stores are off or unreachable. */
export async function getHomeStores(limit = 4): Promise<HomeStore[]> {
  try {
    const { data, error } = await publicDb().rpc("stores_list", { p_search: null, p_sort: "recent", p_limit: limit });
    if (error || !Array.isArray(data)) return [];
    return (data as Array<{ slug: string; name: string; area: string | null; logo_key: string | null; cover_key: string | null; products: number; from_kobo: number | null }>)
      .slice(0, limit)
      .map((row) => ({ slug: row.slug, name: row.name, area: row.area ?? null, logoKey: row.logo_key ?? null, coverKey: row.cover_key ?? null, products: Number(row.products) || 0, fromKobo: typeof row.from_kobo === "number" ? row.from_kobo : null }));
  } catch { return []; }
}

/** Approved, source-backed destinations only (the view already filters to published rows). */
export async function getHomePlaces(limit = 4): Promise<HomePlace[]> {
  try {
    const { data, error } = await publicDb().from("tourism_destinations")
      .select("slug,name,description,visitor_context,location_label")
      .order("published_at", { ascending: false }).limit(limit);
    if (error) return [];
    return (data ?? []).map((row) => ({ slug: row.slug, name: row.name, summary: (row.visitor_context || row.description || "").trim(), location: row.location_label ?? null }));
  } catch { return []; }
}

/** Upcoming published events (anything that started in the last 12 hours still counts as current). */
export async function getHomeEvents(now: number, limit = 3): Promise<HomeEvent[]> {
  try {
    const { data, error } = await publicDb().from("events")
      .select("slug,title,venue,category,starts_at")
      .eq("status", "published").gte("starts_at", new Date(now - 12 * 60 * 60 * 1000).toISOString())
      .order("starts_at", { ascending: true }).limit(limit);
    if (error) return [];
    return (data ?? []).map((row) => ({ slug: row.slug, title: row.title, venue: row.venue ?? null, startsAt: row.starts_at, category: row.category ?? null }));
  } catch { return []; }
}
