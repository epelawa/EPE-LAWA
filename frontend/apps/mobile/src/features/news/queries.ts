/**
 * News data. Reads only the public `published_articles` view (and the
 * published revision pointer for bodies), exactly like the website. Every call
 * goes through `run`/`rows`, so failures surface as typed errors.
 */
import { rows, run, supabase } from "../../lib/supabase";
import type { ArticleCategory, ArticleDetail, NewsListItem, RelatedArticle } from "./types";

export const NEWS_PAGE_SIZE = 12;

const FEED_COLUMNS =
  "id,slug,title,summary,published_at,is_breaking,breaking_until,author_name,category_slug,category_label,cover_url,cover_alt,tags";

/** Shared article links always point at the canonical website URL (never www). */
export const SITE_ORIGIN = "https://epelawa.com";

export function articleShareUrl(slug: string) {
  return `${SITE_ORIGIN}/news/${encodeURIComponent(slug)}`;
}

/** Date filter offered in the filter sheet ("" = any time). */
export const NEWS_PERIODS = [
  { value: "", label: "Any time" },
  { value: "day", label: "Today" },
  { value: "week", label: "This week" },
  { value: "month", label: "This month" },
] as const;
export type NewsPeriod = (typeof NEWS_PERIODS)[number]["value"];

/** Start of the period, rounded down to the hour so repeat requests share a cache key. */
export function periodSince(period: string, now = new Date()): string | null {
  const hours = period === "day" ? 24 : period === "week" ? 24 * 7 : period === "month" ? 24 * 31 : 0;
  if (!hours) return null;
  const since = new Date(now.getTime() - hours * 60 * 60 * 1000);
  since.setMinutes(0, 0, 0);
  return since.toISOString();
}

export async function fetchNewsFeed(offset: number, category = "", period = ""): Promise<NewsListItem[]> {
  let query = supabase().from("published_articles").select(FEED_COLUMNS);
  if (/^[a-z0-9-]{1,60}$/.test(category)) query = query.eq("category_slug", category);
  const since = periodSince(period);
  if (since) query = query.gte("published_at", since);
  return rows<NewsListItem>(
    "news_feed",
    query
      .order("published_at", { ascending: false, nullsFirst: false })
      .order("slug", { ascending: true })
      .range(offset, offset + NEWS_PAGE_SIZE - 1),
  );
}

export async function fetchBreakingNews(now = new Date()): Promise<NewsListItem[]> {
  return rows<NewsListItem>(
    "breaking_news",
    supabase()
      .from("published_articles")
      .select(FEED_COLUMNS)
      .eq("is_breaking", true)
      .gt("breaking_until", now.toISOString())
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(10),
  );
}

export async function fetchArticleCategories(): Promise<ArticleCategory[]> {
  return rows<ArticleCategory>(
    "article_categories",
    supabase().from("categories").select("slug,label").eq("is_active", true).order("sort_order").order("label").limit(30),
  );
}

export async function searchNews(query: string, offset: number, category = "", period = ""): Promise<NewsListItem[]> {
  const trimmed = query.trim().slice(0, 120);
  if (!trimmed) return [];
  const since = periodSince(period);
  let request = supabase()
    .rpc("search_published_news", { p_query: trimmed, p_category: /^[a-z0-9-]{1,60}$/.test(category) ? category : "", p_offset: offset })
    .select(FEED_COLUMNS);
  if (since) request = request.gte("published_at", since);
  return rows<NewsListItem>(
    "news_search",
    request as unknown as PromiseLike<{ data: NewsListItem[] | null; error: { code?: string; message?: string } | null }>,
  );
}

export async function fetchArticleBySlug(slug: string): Promise<ArticleDetail | null> {
  const clean = slug.trim().slice(0, 160);
  if (!clean) return null;
  return run<ArticleDetail>(
    "article",
    supabase()
      .from("published_articles")
      .select(`${FEED_COLUMNS},seo_title,seo_description,cover_credit,cover_caption,author_slug`)
      .eq("slug", clean)
      .maybeSingle(),
  );
}

/**
 * Reads the body of the *published* revision only. Mirrors the website's
 * readPublishedArticleBody: the publication pointer on `articles` is pinned
 * first, so staff RLS can never leak draft content into the app.
 */
export async function fetchPublishedArticleBody(articleId: string): Promise<unknown | null> {
  const publication = await run<{ published_version_id: string | null }>(
    "article_body",
    supabase().from("articles").select("published_version_id").eq("id", articleId).maybeSingle(),
  );
  const publishedVersionId = publication?.published_version_id;
  if (typeof publishedVersionId !== "string") return null;
  const version = await run<{ body: unknown }>(
    "article_body",
    supabase().from("article_versions").select("body").eq("article_id", articleId).eq("id", publishedVersionId).maybeSingle(),
  );
  return version?.body ?? null;
}

export async function fetchRelatedArticles(slug: string, category: string | null): Promise<RelatedArticle[]> {
  let query = supabase()
    .from("published_articles")
    .select("id,slug,title,summary,published_at,cover_url,cover_alt,category_label")
    .neq("slug", slug);
  if (category) query = query.eq("category_slug", category);
  const related = await rows<RelatedArticle>(
    "related",
    query.order("published_at", { ascending: false, nullsFirst: false }).order("slug", { ascending: true }).limit(4),
  );
  if (related.length || !category) return related;
  return fetchRelatedArticles(slug, null);
}

/** View counts from the public engagement view (0 when the story has none yet). */
export async function fetchArticleEngagement(articleId: string): Promise<{ views: number; readMinutes: number | null }> {
  const row = await run<{ view_count: number | string | null; read_minutes: number | null }>(
    "article_engagement",
    supabase().from("published_article_engagement").select("view_count,read_minutes").eq("article_id", articleId).maybeSingle(),
  );
  return { views: Number(row?.view_count) || 0, readMinutes: row?.read_minutes ?? null };
}
