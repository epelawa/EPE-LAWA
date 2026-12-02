/**
 * Home dashboard queries (master prompt Part 6). Each section reads exactly the
 * same public sources the website reads — `published_articles`,
 * `published_article_engagement`, `forum_threads`/`forum_categories`,
 * `published_businesses` and `published_people` — with the website's filters
 * (open/locked threads, deleted_at null, verified-first directory). Errors are
 * thrown with a `source:code` tag so each section can fail independently.
 */
import { supabase } from "../../lib/supabase";
import type { HomeBusiness, HomePerson, HomeStory, HomeThread } from "./types";

export const HOME_LATEST_LIMIT = 4;
export const HOME_TRENDING_LIMIT = 5;
export const HOME_SQUARE_LIMIT = 3;
export const HOME_BUSINESS_LIMIT = 6;
export const HOME_PEOPLE_LIMIT = 6;

const STORY_COLUMNS =
  "id,slug,title,summary,published_at,author_name,category_slug,category_label,cover_url,cover_alt,is_breaking";

export async function fetchHomeLatest(limit = HOME_LATEST_LIMIT): Promise<HomeStory[]> {
  const count = Math.max(1, Math.min(Math.trunc(limit), 20));
  const { data, error } = await supabase()
    .from("published_articles")
    .select(STORY_COLUMNS)
    .order("published_at", { ascending: false, nullsFirst: false })
    .order("slug", { ascending: true })
    .limit(count);
  if (error) throw new Error(`home_latest_failed:${error.code ?? "unknown"}`);
  return (data ?? []) as HomeStory[];
}

/**
 * Trending = the most-read recent stories, using the public aggregate view the
 * website uses for view counts. Only stories that actually have views appear;
 * when nobody has read anything yet the section is honestly empty.
 */
export async function fetchHomeTrending(limit = HOME_TRENDING_LIMIT): Promise<HomeStory[]> {
  const count = Math.max(1, Math.min(Math.trunc(limit), 20));
  const engagement = await supabase()
    .from("published_article_engagement")
    .select("article_id,view_count")
    .gt("view_count", 0)
    .order("view_count", { ascending: false })
    .limit(count);
  if (engagement.error) throw new Error(`home_trending_failed:${engagement.error.code ?? "unknown"}`);
  const rows = (engagement.data ?? []) as { article_id: string; view_count: number | string }[];
  const ids = [...new Set(rows.map((row) => row.article_id).filter(Boolean))];
  if (ids.length === 0) return [];
  const stories = await supabase().from("published_articles").select(STORY_COLUMNS).in("id", ids);
  if (stories.error) throw new Error(`home_trending_failed:${stories.error.code ?? "unknown"}`);
  const byId = new Map(((stories.data ?? []) as HomeStory[]).map((story) => [story.id, story]));
  const viewsById = new Map(rows.map((row) => [row.article_id, Number(row.view_count) || 0]));
  return ids
    .map((id) => byId.get(id))
    .filter((story): story is HomeStory => Boolean(story))
    .map((story) => ({ ...story, views: viewsById.get(story.id) ?? 0 }))
    .sort((a, b) => (b.views ?? 0) - (a.views ?? 0))
    .slice(0, count);
}

/** Village Square preview: only open/locked, undeleted threads, newest activity first. */
export async function fetchSquarePreview(limit = HOME_SQUARE_LIMIT): Promise<HomeThread[]> {
  const count = Math.max(1, Math.min(Math.trunc(limit), 10));
  const [threads, categories] = await Promise.all([
    supabase()
      .from("forum_threads")
      .select("id,slug,title,post_count,last_activity_at,category_id")
      .in("state", ["open", "locked"])
      .is("deleted_at", null)
      .order("last_activity_at", { ascending: false, nullsFirst: false })
      .limit(count),
    supabase().from("forum_categories").select("id,name").eq("is_active", true).limit(50),
  ]);
  if (threads.error) throw new Error(`home_square_failed:${threads.error.code ?? "unknown"}`);
  if (categories.error) throw new Error(`home_square_failed:${categories.error.code ?? "unknown"}`);
  const categoryNames = new Map(
    ((categories.data ?? []) as { id: string; name: string }[]).map((row) => [row.id, row.name]),
  );
  return ((threads.data ?? []) as {
    id: string;
    slug: string;
    title: string;
    post_count: number | null;
    last_activity_at: string | null;
    category_id: string | null;
  }[]).map((row) => ({
    id: row.id,
    slug: row.slug,
    title: row.title,
    post_count: row.post_count,
    last_activity_at: row.last_activity_at,
    category_label: row.category_id ? categoryNames.get(row.category_id) ?? null : null,
  }));
}

/** Featured businesses from the public directory view, verified first (website's default sort). */
export async function fetchFeaturedBusinesses(limit = HOME_BUSINESS_LIMIT): Promise<HomeBusiness[]> {
  const count = Math.max(1, Math.min(Math.trunc(limit), 20));
  const { data, error } = await supabase()
    .from("published_businesses")
    .select("id,slug,name,category_slug,category_label,area,is_verified,logo_key")
    .order("is_verified", { ascending: false })
    .order("published_at", { ascending: false, nullsFirst: false })
    .limit(count);
  if (error) throw new Error(`home_businesses_failed:${error.code ?? "unknown"}`);
  return (data ?? []) as HomeBusiness[];
}

/** Who Is Who preview from the editorially managed public directory, A→Z. */
export async function fetchHomePeople(limit = HOME_PEOPLE_LIMIT): Promise<HomePerson[]> {
  const count = Math.max(1, Math.min(Math.trunc(limit), 20));
  const { data, error } = await supabase()
    .from("published_people")
    .select("id,slug,full_name,preferred_name,community,is_verified,portrait_key,portrait_alt")
    .order("full_name", { ascending: true })
    .order("id", { ascending: true })
    .limit(count);
  if (error) throw new Error(`home_people_failed:${error.code ?? "unknown"}`);
  return (data ?? []) as HomePerson[];
}
