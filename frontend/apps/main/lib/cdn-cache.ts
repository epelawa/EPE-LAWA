/**
 * Public list pages that read the address bar (?q=, ?page=, ?tag=…) render on
 * request, but they show the same thing to every visitor (no sign-in, no
 * cookies), so Vercel's CDN may keep each address for a minute. Only these
 * paths, only GET/HEAD page loads, and never in-app navigations (those carry
 * the RSC header and their own cache key). Private pages are never listed here.
 */
const CDN_LIST_PAGES: readonly RegExp[] = [
  /^\/news\/?$/,
  /^\/news\/author\/[^/]+\/?$/,
  /^\/business-directory\/?$/,
  /^\/who-is-who\/?$/,
  /^\/tourism\/?$/,
  /^\/itan-ilu-mi\/?$/,
  /^\/map\/contribute\/?$/,
  // The Village Square page (chats live in the app).
  /^\/forum\/?$/,
  // Stores, the gallery, broadcasters, about and careers are public and identical
  // for every visitor, so the CDN carries them between rebuilds too.
  /^\/stores\/?$/,
  /^\/gallery\/?$/,
  /^\/broadcasters\/?$/,
  /^\/about\/?$/,
  /^\/careers\/?$/,
];

/** Fresh for 60 s, then served stale for up to 5 minutes while one request rebuilds it. */
export const CDN_LIST_CACHE = "s-maxage=60, stale-while-revalidate=300";

export function cdnListCacheHeader(method: string, pathname: string, headers: Headers): string | null {
  if (method !== "GET" && method !== "HEAD") return null;
  // Do not opt credential-bearing, preview or build-specific requests into a
  // public HTML cache, even if a caller omitted the usual RSC marker.
  for (const name of ["authorization", "cookie", "rsc", "next-router-prefetch", "next-action", "next-router-state-tree", "next-url", "x-nextjs-data", "range"]) {
    if (headers.has(name)) return null;
  }
  if (/\b(?:no-cache|no-store)\b/i.test(headers.get("cache-control") ?? "")) return null;
  return CDN_LIST_PAGES.some((pattern) => pattern.test(pathname)) ? CDN_LIST_CACHE : null;
}
