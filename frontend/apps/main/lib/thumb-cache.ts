/**
 * Cache lifetimes for GET /api/media/thumb (kept here because route files may only
 * export route handlers and segment options). See the route for when each applies.
 */
/** Same lifetime as a resized answer: the stored picture under a key does not change into another picture. */
export const THUMB_CACHE = "public, max-age=604800, s-maxage=2592000, stale-while-revalidate=86400";
/** The original is the right answer for this key (already smaller, gone, or not resizable). */
export const ORIGINAL_REDIRECT_CACHE = "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400";
/** Upstream hiccup: retry soon, but absorb a burst of identical requests meanwhile. */
export const TRANSIENT_REDIRECT_CACHE = "public, max-age=60, s-maxage=60";

/**
 * The CDN keys this route on the raw query string, so every spelling of the same
 * request is a separate cache entry and a fresh fetch + resize. Real callers (the
 * Android app's thumbUrl, the storage desk) always send `key=<encodeURIComponent>&w=N`
 * with an optional `&q=N`. Shapes no caller produces are refused up front so a stranger
 * cannot turn one stored picture into unlimited resizes with `&x=1`, `&x=2`, ...,
 * `w=0x140` or `%61`-style re-encodings. Deliberately not a byte-exact canonical match:
 * reserved characters such as "/" may arrive either encoded or not.
 *
 * Returns null when the shape is acceptable (the values are validated separately).
 */
const THUMB_PARAM = /^(key|w|q)=(.*)$/;
const ENCODED_UNRESERVED = /%(?:[46][1-9a-f]|[57][0-9a]|3[0-9]|2d|2e|5f|7e)/i;
export function thumbQueryProblem(search: string): string | null {
  const query = search.startsWith("?") ? search.slice(1) : search;
  if (!query || query.length > 1400) return "shape";
  const seen = new Set<string>();
  for (const part of query.split("&")) {
    const match = THUMB_PARAM.exec(part);
    if (!match || seen.has(match[1])) return "shape";
    seen.add(match[1]);
    const value = match[2];
    if (match[1] === "w" && !/^(320|480|720)$/.test(value)) return "shape";
    if (match[1] === "q" && !/^(45|70)$/.test(value)) return "shape";
    if (match[1] === "key" && (!value || ENCODED_UNRESERVED.test(value))) return "shape";
  }
  return seen.has("key") && seen.has("w") ? null : "shape";
}
