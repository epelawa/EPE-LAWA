import { NextResponse } from "next/server";
import { cleanSearchQuery, parseSearchCategory, searchSite, type SearchOutcome } from "../../../lib/site-search";

export const dynamic = "force-dynamic";

/**
 * Small per-instance cache: the same query within a minute is answered from
 * memory instead of running the five collection lookups again. Only successful
 * answers are kept, so an outage is never cached.
 */
const CACHE_MS = 60 * 1000;
const CACHE_MAX = 300;
const cache = new Map<string, { at: number; outcome: SearchOutcome }>();

function cached(key: string): SearchOutcome | null {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_MS) { cache.delete(key); return null; }
  return hit.outcome;
}

function remember(key: string, outcome: SearchOutcome) {
  cache.delete(key);
  cache.set(key, { at: Date.now(), outcome });
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
}

/** JSON search used by the header search dialog. Read-only; published content only. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const query = cleanSearchQuery(url.searchParams.get("q"));
  const category = parseSearchCategory(url.searchParams.get("type"));
  const key = `${category}:${query.toLowerCase()}`;
  const outcome = cached(key) ?? (await searchSite(query, category));
  if (outcome.state === "ok") remember(key, outcome);
  return NextResponse.json(outcome, {
    status: outcome.state === "error" ? 503 : 200,
    headers: { "cache-control": outcome.state === "ok" ? "private, max-age=60" : "no-store" },
  });
}
