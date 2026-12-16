/**
 * News on this phone, so the News page opens like chat does when data is off:
 * everything already seen shows at once (no skeleton), and anything new arrives
 * when the connection is back. Plain, unencrypted disk storage — this is all
 * public, published content. Bounded: 12 pages per feed key, 24 articles,
 * refreshed whenever the network answers.
 */
import { readJson, writeJson } from "../../lib/storage";
import type { ArticleCategory, ArticleDetail, NewsListItem } from "./types";

const FEED_PAGES = 12;
const ARTICLE_MAX = 24;

type CachedFeed = { at: number; pages: NewsListItem[][] };
type CachedArticle = { at: number; detail: ArticleDetail; body: unknown | null };

const feedFile = (category: string, period: string) => `news-feed-${category || "all"}-${period || "any"}.v1`;
const ARTICLE_FILE = "news-articles.v1";

const feedMemory = new Map<string, CachedFeed>();
const saves = new Map<string, ReturnType<typeof setTimeout>>();

function schedule(file: string, flush: () => void): void {
  const previous = saves.get(file);
  if (previous) clearTimeout(previous);
  saves.set(file, setTimeout(() => { saves.delete(file); flush(); }, 400));
}

/** Adds one fetched page at its offset; the newest page wins on overlap. */
export function rememberFeedPage(category: string, period: string, offset: number, items: NewsListItem[]): void {
  if (!items.length) return;
  const key = feedFile(category, period);
  const current = feedMemory.get(key) ?? { at: 0, pages: [] as NewsListItem[][] };
  const pages = [...current.pages];
  while (pages.length <= offset / 12) pages.push([]);
  pages[offset / 12] = items.slice(0, 12);
  const trimmed = { at: Date.now(), pages: pages.slice(0, FEED_PAGES) };
  feedMemory.set(key, trimmed);
  schedule(key, () => void writeJson(key, trimmed).catch(() => undefined));
}

export async function cachedFeed(category: string, period: string): Promise<NewsListItem[]> {
  const key = feedFile(category, period);
  const hot = feedMemory.get(key) ?? (await readJson<CachedFeed | null>(key, null).catch(() => null));
  if (!hot || !Array.isArray(hot.pages)) return [];
  if (!feedMemory.has(key)) feedMemory.set(key, hot);
  const seen = new Set<string>();
  const merged: NewsListItem[] = [];
  for (const page of hot.pages) {
    for (const item of page ?? []) {
      if (!item?.slug || seen.has(item.slug)) continue;
      seen.add(item.slug);
      merged.push(item);
    }
  }
  return merged;
}

let breaking: NewsListItem[] | null = null;
export function rememberBreaking(items: NewsListItem[]): void {
  if (!items.length) return;
  breaking = items;
  schedule("news-breaking.v1", () => void writeJson("news-breaking.v1", { at: Date.now(), items }).catch(() => undefined));
}
export async function cachedBreaking(): Promise<NewsListItem[]> {
  if (breaking) return breaking;
  const saved = await readJson<{ at: number; items: NewsListItem[] } | null>("news-breaking.v1", null).catch(() => null);
  breaking = saved?.items ?? [];
  return breaking;
}

let categories: ArticleCategory[] | null = null;
export function rememberCategories(items: ArticleCategory[]): void {
  if (!items.length) return;
  categories = items;
  schedule("news-categories.v1", () => void writeJson("news-categories.v1", { at: Date.now(), items }).catch(() => undefined));
}
export async function cachedCategories(): Promise<ArticleCategory[]> {
  if (categories) return categories;
  const saved = await readJson<{ at: number; items: ArticleCategory[] } | null>("news-categories.v1", null).catch(() => null);
  categories = saved?.items ?? [];
  return categories;
}

const articlesMemory = new Map<string, CachedArticle>();
let articlesFlushTimer: ReturnType<typeof setTimeout> | null = null;

async function articleStore(): Promise<Record<string, CachedArticle>> {
  const saved = await readJson<Record<string, CachedArticle> | null>(ARTICLE_FILE, null).catch(() => null);
  for (const [slug, entry] of Object.entries(saved ?? {})) if (entry && typeof entry === "object" && "detail" in entry && entry.detail) articlesMemory.set(slug, entry as CachedArticle);
  return Object.fromEntries(articlesMemory);
}

function flushArticles(): void {
  if (articlesFlushTimer) return;
  articlesFlushTimer = setTimeout(() => {
    articlesFlushTimer = null;
    const entries = [...articlesMemory.entries()].sort((a, b) => (b[1].at ?? 0) - (a[1].at ?? 0)).slice(0, ARTICLE_MAX);
    articlesMemory.clear();
    for (const [slug, entry] of entries) articlesMemory.set(slug, entry);
    void writeJson(ARTICLE_FILE, Object.fromEntries(entries)).catch(() => undefined);
  }, 600);
}

export function rememberArticle(slug: string, detail: ArticleDetail, body: unknown | null): void {
  articlesMemory.set(slug, { at: Date.now(), detail, body });
  flushArticles();
}

/** The saved story (detail + body), or null when this phone never read it. */
export async function cachedArticle(slug: string): Promise<{ detail: ArticleDetail; body: unknown | null } | null> {
  const hot = articlesMemory.get(slug);
  if (hot) return hot;
  const saved = await articleStore();
  return saved[slug] ?? null;
}

/** Words match in title, summary or category label — used for offline search. */
export function matchesOffline(item: NewsListItem, needle: string): boolean {
  const hay = `${item.title} ${item.summary ?? ""} ${item.category_label ?? ""}`.toLowerCase();
  return needle.toLowerCase().split(/\s+/).filter(Boolean).every((word) => hay.includes(word));
}

/** Story bodies by article id (the page loads the body after the detail). */
const BODY_FILE = "news-bodies.v1";
const bodyMemory = new Map<string, unknown>();
let bodyFlushTimer: ReturnType<typeof setTimeout> | null = null;

export function rememberBody(articleId: string, body: unknown): void {
  if (body === null || body === undefined) return;
  bodyMemory.set(articleId, body);
  if (bodyFlushTimer) return;
  bodyFlushTimer = setTimeout(() => {
    bodyFlushTimer = null;
    const entries = [...bodyMemory.entries()].slice(0, ARTICLE_MAX);
    bodyMemory.clear();
    for (const [id, value] of entries) bodyMemory.set(id, value);
    void writeJson(BODY_FILE, Object.fromEntries(entries)).catch(() => undefined);
  }, 600);
}

export async function cachedBody(articleId: string): Promise<unknown | null> {
  if (bodyMemory.has(articleId)) return bodyMemory.get(articleId) ?? null;
  const saved = await readJson<Record<string, unknown> | null>(BODY_FILE, null).catch(() => null);
  if (saved && typeof saved === "object") for (const [id, value] of Object.entries(saved)) if (!bodyMemory.has(id)) bodyMemory.set(id, value);
  return bodyMemory.get(articleId) ?? null;
}

/** Offline search: the feeds already on this phone, filtered by the words typed. */
export async function offlineSearch(query: string, limit = NEWS_SEARCH_MAX): Promise<NewsListItem[]> {
  const needle = query.trim();
  if (!needle) return [];
  const pool = await cachedFeed("", "");
  const hits = pool.filter((item) => matchesOffline(item, needle));
  return hits.slice(0, limit);
}

const NEWS_SEARCH_MAX = 30;
