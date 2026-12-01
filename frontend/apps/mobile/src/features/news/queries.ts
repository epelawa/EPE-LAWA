import { supabase } from "../../lib/supabase";
import type { ArticleDetail, NewsListItem, RelatedArticle } from "./types";

export const NEWS_PAGE_SIZE = 12;

const FEED_COLUMNS =
  "id,slug,title,summary,published_at,is_breaking,breaking_until,author_name,category_slug,category_label,cover_url,cover_alt,tags";

/** Canonical website origin — shared article links always point here. */
export const SITE_ORIGIN = "https://epelawa.com";

export function articleShareUrl(slug: string) {
  return `${SITE_ORIGIN}/news/${encodeURIComponent(slug)}`;
}

export async function fetchNewsFeed(offset: number): Promise<NewsListItem[]> {
  const { data, error } = await supabase()
    .from("published_articles")
    .select(FEED_COLUMNS)
    .order("published_at", { ascending: false, nullsFirst: false })
    .order("slug", { ascending: true })
    .range(offset, offset + NEWS_PAGE_SIZE - 1);
  if (error) throw new Error(`news_feed_failed:${error.code ?? "unknown"}`);
  return (data ?? []) as NewsListItem[];
}

export async function fetchBreakingNews(now = new Date()): Promise<NewsListItem[]> {
  const { data, error } = await supabase()
    .from("published_articles")
    .select(FEED_COLUMNS)
    .eq("is_breaking", true)
    .gt("breaking_until", now.toISOString())
    .order("published_at", { ascending: false, nullsFirst: false })
    .limit(10);
  if (error) throw new Error(`breaking_news_failed:${error.code ?? "unknown"}`);
  return (data ?? []) as NewsListItem[];
}

export async function searchNews(query: string, offset: number): Promise<NewsListItem[]> {
  const trimmed = query.trim().slice(0, 120);
  if (!trimmed) return [];
  const { data, error } = await supabase()
    .rpc("search_published_news", { p_query: trimmed, p_category: "", p_offset: offset })
    .select(FEED_COLUMNS);
  if (error) throw new Error(`news_search_failed:${error.code ?? "unknown"}`);
  return (data ?? []) as NewsListItem[];
}

export async function fetchArticleBySlug(slug: string): Promise<ArticleDetail | null> {
  const { data: article, error } = await supabase()
    .from("published_articles")
    .select(
      `${FEED_COLUMNS},seo_title,seo_description,cover_credit,cover_caption,author_slug`,
    )
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw new Error(`article_failed:${error.code ?? "unknown"}`);
  if (!article) return null;
  return article as ArticleDetail;
}

/**
 * Reads the body of the *published* revision only. Mirrors the website's
 * readPublishedArticleBody: the publication pointer on `articles` is pinned
 * first, so staff RLS can never leak draft content into the app.
 */
export async function fetchPublishedArticleBody(
  articleId: string,
): Promise<unknown | null> {
  const { data: publication, error } = await supabase()
    .from("articles")
    .select("published_version_id")
    .eq("id", articleId)
    .maybeSingle();
  if (error) throw new Error(`article_body_failed:${error.code ?? "unknown"}`);
  const publishedVersionId = publication?.published_version_id;
  if (typeof publishedVersionId !== "string") return null;
  const { data, error: bodyError } = await supabase()
    .from("article_versions")
    .select("body")
    .eq("article_id", articleId)
    .eq("id", publishedVersionId)
    .maybeSingle();
  if (bodyError) throw new Error(`article_body_failed:${bodyError.code ?? "unknown"}`);
  return data?.body ?? null;
}

export async function fetchRelatedArticles(slug: string): Promise<RelatedArticle[]> {
  const { data, error } = await supabase()
    .from("published_articles")
    .select("slug,title,summary,published_at,cover_url,cover_alt,category_label")
    .neq("slug", slug)
    .order("published_at", { ascending: false, nullsFirst: false })
    .order("slug", { ascending: true })
    .limit(3);
  if (error) throw new Error(`related_failed:${error.code ?? "unknown"}`);
  return (data ?? []) as RelatedArticle[];
}
