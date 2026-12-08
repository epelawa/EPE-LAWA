import { publicDb } from "../../lib/supabase-public";
import { absoluteUrl, isIndexingAllowed } from "../../lib/site";
import { newsArticlePath } from "../../lib/news-urls";

export const revalidate = 300;

type NewsRow = { slug: string; title: string; published_at: string | null };

const escapeXml = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/**
 * /news-sitemap.xml — Google News sitemap: published stories from the last 48 hours
 * (Google's limit), at most 1000, from the same gated `published_articles` view as every
 * public news page. An empty but valid urlset is returned when nothing is that recent.
 */
export async function GET(): Promise<Response> {
  if (!isIndexingAllowed()) return new Response("Not found", { status: 404 });
  const since = new Date(Date.now() - 48 * 3_600_000).toISOString();
  let rows: NewsRow[] = [];
  try {
    const { data, error } = await publicDb().from("published_articles").select("slug,title,published_at")
      .gte("published_at", since).order("published_at", { ascending: false }).limit(1000);
    if (error) return new Response("Temporarily unavailable", { status: 503, headers: { "Cache-Control": "no-store" } });
    rows = (data ?? []) as NewsRow[];
  } catch {
    return new Response("Temporarily unavailable", { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  const urls = rows.filter((row) => row.published_at).map((row) => [
    "  <url>",
    `    <loc>${escapeXml(absoluteUrl(newsArticlePath(row.slug)))}</loc>`,
    "    <news:news>",
    "      <news:publication><news:name>EPE LAWA</news:name><news:language>en</news:language></news:publication>",
    `      <news:publication_date>${new Date(row.published_at as string).toISOString()}</news:publication_date>`,
    `      <news:title>${escapeXml(row.title)}</news:title>`,
    "    </news:news>",
    "  </url>",
  ].join("\n")).join("\n");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">\n${urls}${urls ? "\n" : ""}</urlset>\n`;
  return new Response(xml, { headers: { "content-type": "application/xml; charset=utf-8", "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } });
}
