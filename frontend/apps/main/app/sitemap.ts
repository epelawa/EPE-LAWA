import type { MetadataRoute } from "next";
import { absoluteUrl, isIndexingAllowed } from "../lib/site";
import { publicDb } from "../lib/supabase-public";

/**
 * Only public pages that actually render content. Members pages, the status reference
 * route and anything behind a session stay out.
 */
// Cached at the edge and rebuilt at most hourly; detail pages are added when
// they are published and crawlers do not need a fresh list on every hit.
export const revalidate = 3600;

export const publicPaths = [
  "/",
  "/news",
  "/itan-ilu-mi",
  "/forum",
  "/map",
  "/business-directory",
  "/stores",
  "/tourism",
  "/radio",
  "/live",
  "/broadcasters",
  "/careers",
  "/who-is-who",
  "/about",
  "/contact",
  "/guidelines",
  "/delete-account",
  "/privacy",
  "/terms",
  "/photo-credits",
  "/editorial-policy",
  "/corrections",
  "/get-the-app",
] as const;

const MAX_PUBLIC_DETAIL_URLS_PER_SECTION = 1000;
type PublishedRow = { slug?: unknown; published_at?: unknown };

type ChangeFrequency = NonNullable<MetadataRoute.Sitemap[number]["changeFrequency"]>;

const STATIC_PAGE_META: Record<(typeof publicPaths)[number], { changeFrequency: ChangeFrequency; priority: number }> = {
  "/": { changeFrequency: "daily", priority: 1 },
  "/news": { changeFrequency: "daily", priority: 0.9 },
  "/itan-ilu-mi": { changeFrequency: "weekly", priority: 0.8 },
  "/forum": { changeFrequency: "monthly", priority: 0.5 },
  "/map": { changeFrequency: "weekly", priority: 0.7 },
  "/business-directory": { changeFrequency: "daily", priority: 0.8 },
  "/stores": { changeFrequency: "daily", priority: 0.7 },
  "/tourism": { changeFrequency: "weekly", priority: 0.8 },
  "/radio": { changeFrequency: "daily", priority: 0.8 },
  "/live": { changeFrequency: "hourly", priority: 0.7 },
  "/broadcasters": { changeFrequency: "weekly", priority: 0.7 },
  "/careers": { changeFrequency: "weekly", priority: 0.7 },
  "/who-is-who": { changeFrequency: "weekly", priority: 0.7 },
  "/about": { changeFrequency: "monthly", priority: 0.5 },
  "/contact": { changeFrequency: "monthly", priority: 0.5 },
  "/guidelines": { changeFrequency: "monthly", priority: 0.3 },
  "/delete-account": { changeFrequency: "yearly", priority: 0.2 },
  "/privacy": { changeFrequency: "yearly", priority: 0.2 },
  "/terms": { changeFrequency: "yearly", priority: 0.2 },
  "/photo-credits": { changeFrequency: "monthly", priority: 0.2 },
  "/editorial-policy": { changeFrequency: "yearly", priority: 0.4 },
  "/corrections": { changeFrequency: "yearly", priority: 0.3 },
  "/get-the-app": { changeFrequency: "monthly", priority: 0.5 },
};

const SECTION_META: Record<string, { changeFrequency: ChangeFrequency; priority: number }> = {
  "/news": { changeFrequency: "weekly", priority: 0.7 },
  "/tourism": { changeFrequency: "monthly", priority: 0.7 },
  "/business-directory": { changeFrequency: "weekly", priority: 0.7 },
  "/who-is-who": { changeFrequency: "monthly", priority: 0.6 },
};

/** Pure helper: accept only non-empty public slugs and encode them as one path segment. */
export function buildPublicDetailEntries(prefix: string, rows: readonly PublishedRow[]): MetadataRoute.Sitemap {
  const meta = SECTION_META[prefix] ?? { changeFrequency: "monthly" as ChangeFrequency, priority: 0.5 };
  return rows.flatMap((row) => {
    const slug = typeof row?.slug === "string" ? row.slug.trim() : "";
    if (!slug || slug.length > 300) return [];
    const publishedAt = typeof row.published_at === "string" ? new Date(row.published_at) : null;
    const lastModified = publishedAt && Number.isFinite(publishedAt.getTime()) ? publishedAt : undefined;
    return [{
      url: absoluteUrl(`${prefix}/${encodeURIComponent(slug)}`),
      ...(lastModified ? { lastModified } : {}),
      changeFrequency: meta.changeFrequency,
      priority: meta.priority,
    }];
  });
}

function updateListingLastModified(
  entries: MetadataRoute.Sitemap,
  pathname: string,
  rows: readonly PublishedRow[],
): void {
  const dates = rows
    .map((row) => typeof row.published_at === "string" ? new Date(row.published_at).getTime() : Number.NaN)
    .filter(Number.isFinite);
  if (!dates.length) return;
  const index = entries.findIndex((entry) => entry.url === absoluteUrl(pathname));
  if (index >= 0) entries[index] = { ...entries[index], lastModified: new Date(Math.max(...dates)) };
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (!isIndexingAllowed()) return [];
  const entries: MetadataRoute.Sitemap = publicPaths.map((pathname) => ({
    url: absoluteUrl(pathname),
    changeFrequency: STATIC_PAGE_META[pathname].changeFrequency,
    priority: STATIC_PAGE_META[pathname].priority,
  }));
  try {
    const supabase = publicDb();
    const [articleResult, destinationResult, businessResult, personResult] = await Promise.all([
      supabase.from("published_articles").select("slug,published_at")
        .not("published_at", "is", null).order("published_at", { ascending: false, nullsFirst: false })
        .limit(MAX_PUBLIC_DETAIL_URLS_PER_SECTION),
      // Tourism destinations are inserted only after staff publication; their anon RLS policy is public-read.
      supabase.from("tourism_destinations").select("slug,published_at")
        .order("published_at", { ascending: false, nullsFirst: false }).limit(MAX_PUBLIC_DETAIL_URLS_PER_SECTION),
      // The security-invoker view contains only non-deleted, published businesses.
      supabase.from("published_businesses").select("slug,published_at")
        .order("published_at", { ascending: false, nullsFirst: false }).limit(MAX_PUBLIC_DETAIL_URLS_PER_SECTION),
      // The security-invoker view contains only non-deleted, published people.
      supabase.from("published_people").select("slug,published_at")
        .order("published_at", { ascending: false, nullsFirst: false }).limit(MAX_PUBLIC_DETAIL_URLS_PER_SECTION),
    ]);

    const collections = [
      { pathname: "/news", prefix: "/news", result: articleResult },
      { pathname: "/tourism", prefix: "/tourism", result: destinationResult },
      { pathname: "/business-directory", prefix: "/business-directory", result: businessResult },
      { pathname: "/who-is-who", prefix: "/who-is-who", result: personResult },
    ] as const;
    for (const collection of collections) {
      if (collection.result.error) continue;
      const rows = (collection.result.data ?? []) as PublishedRow[];
      entries.push(...buildPublicDetailEntries(collection.prefix, rows));
      updateListingLastModified(entries, collection.pathname, rows);
    }
  } catch {
    // Static public routes still ship when the database is unreachable.
  }
  return entries;
}
