/**
 * Home dashboard queries. Each section reads exactly the same public sources
 * the website reads — `published_articles`, `published_article_engagement`,
 * `forum_threads`/`forum_categories`, `published_businesses` and
 * `published_people` — with the website's filters (open/locked threads,
 * deleted_at null, verified-first directory). Errors are typed AppErrors so
 * each section fails, explains and retries independently.
 */
import { rows, supabase } from "../../lib/supabase";
import type { HomeBusiness, HomePerson, HomeStory, HomeThread } from "./types";

export const HOME_LATEST_LIMIT = 6;
export const HOME_TRENDING_LIMIT = 5;
export const HOME_SQUARE_LIMIT = 3;
export const HOME_BUSINESS_LIMIT = 8;
export const HOME_PEOPLE_LIMIT = 8;

const STORY_COLUMNS =
  "id,slug,title,summary,published_at,author_name,category_slug,category_label,cover_url,cover_alt,is_breaking";

function clamp(limit: number, max: number) {
  return Math.max(1, Math.min(Math.trunc(limit), max));
}

export async function fetchHomeLatest(limit = HOME_LATEST_LIMIT): Promise<HomeStory[]> {
  return rows<HomeStory>(
    "home_latest",
    supabase()
      .from("published_articles")
      .select(STORY_COLUMNS)
      .order("published_at", { ascending: false, nullsFirst: false })
      .order("slug", { ascending: true })
      .limit(clamp(limit, 20)),
  );
}

/**
 * Trending ("Hot in Epe") = the newest stories ranked by real engagement:
 * views in the last 7 days, comments and likes, weighted towards recent
 * publication (public.trending_articles). One RPC + one row fetch; the home
 * screen refreshes it every 5 minutes while open. Counts are real — when
 * nothing has been published yet the section is honestly empty.
 */
export async function fetchHomeTrending(limit = HOME_TRENDING_LIMIT): Promise<HomeStory[]> {
  const count = clamp(limit, 20);
  const ranked = await rows<{ article_id: string; views: number | string; comments: number | string; likes: number | string }>(
    "home_trending",
    supabase().rpc("trending_articles", { p_limit: count }) as unknown as PromiseLike<{ data: { article_id: string; views: number | string; comments: number | string; likes: number | string }[] | null; error: { code?: string; message?: string } | null }>,
  );
  const ids = [...new Set(ranked.map((row) => row.article_id).filter(Boolean))];
  if (ids.length === 0) return [];
  const stories = await rows<HomeStory>("home_trending", supabase().from("published_articles").select(STORY_COLUMNS).in("id", ids));
  const byId = new Map(stories.map((story) => [story.id, story]));
  const statsById = new Map(ranked.map((row) => [row.article_id, row]));
  // Keep the RPC's ranking order.
  return ids
    .map((id) => byId.get(id))
    .filter((story): story is HomeStory => Boolean(story))
    .map((story) => ({ ...story, views: Number(statsById.get(story.id)?.views) || 0 }))
    .slice(0, count);
}

/** Village Square preview: only open/locked, undeleted threads, newest activity first. */
export async function fetchSquarePreview(limit = HOME_SQUARE_LIMIT): Promise<HomeThread[]> {
  const [threads, categories] = await Promise.all([
    rows<{ id: string; slug: string; title: string; post_count: number | null; last_activity_at: string | null; category_id: string | null; author_id: string | null }>(
      "home_square",
      supabase()
        .from("forum_threads")
        .select("id,slug,title,post_count,last_activity_at,category_id,author_id")
        .in("state", ["open", "locked"])
        .is("deleted_at", null)
        .order("last_activity_at", { ascending: false, nullsFirst: false })
        .limit(clamp(limit, 10)),
    ),
    rows<{ id: string; name: string }>("home_square", supabase().from("forum_categories").select("id,name").eq("is_active", true).limit(50)),
  ]);
  const categoryNames = new Map(categories.map((row) => [row.id, row.name]));
  return threads.map((row) => ({
    id: row.id,
    slug: row.slug,
    title: row.title,
    post_count: row.post_count,
    last_activity_at: row.last_activity_at,
    category_label: row.category_id ? categoryNames.get(row.category_id) ?? null : null,
    author_id: row.author_id,
  }));
}

/** Featured businesses from the public directory view, verified first (website's default sort). */
export async function fetchFeaturedBusinesses(limit = HOME_BUSINESS_LIMIT): Promise<HomeBusiness[]> {
  return rows<HomeBusiness>(
    "home_businesses",
    supabase()
      .from("published_businesses")
      .select("id,slug,name,category_slug,category_label,area,is_verified,logo_key")
      .order("is_verified", { ascending: false })
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(clamp(limit, 20)),
  );
}

/** Who Is Who preview from the editorially managed public directory, verified first then A→Z. */
export async function fetchHomePeople(limit = HOME_PEOPLE_LIMIT): Promise<HomePerson[]> {
  return rows<HomePerson>(
    "home_people",
    supabase()
      .from("published_people")
      .select("id,slug,full_name,preferred_name,community,is_verified,portrait_key,portrait_alt")
      .order("is_verified", { ascending: false })
      .order("full_name", { ascending: true })
      .limit(clamp(limit, 20)),
  );
}
