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
  // Forum lists: the member's greeting and unread markers are added in the browser.
  // Conversations themselves (/forum/thread/…) stay live for every request.
  /^\/forum\/?$/,
  /^\/forum\/category\/[^/]+\/?$/,
];

/** Fresh for 60 s, then served stale for up to 5 minutes while one request rebuilds it. */
export const CDN_LIST_CACHE = "s-maxage=60, stale-while-revalidate=300";

export function cdnListCacheHeader(method: string, pathname: string, headers: Headers): string | null {
  if (method !== "GET" && method !== "HEAD") return null;
  if (headers.has("rsc") || headers.has("next-router-prefetch") || headers.has("next-action")) return null;
  return CDN_LIST_PAGES.some((pattern) => pattern.test(pathname)) ? CDN_LIST_CACHE : null;
}
