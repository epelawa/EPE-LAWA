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
