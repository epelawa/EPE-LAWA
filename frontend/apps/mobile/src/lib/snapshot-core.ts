import { WEATHER_PLACES } from "../features/weather/places";
import { weatherCoordinates } from "../features/weather/core";

/**
 * Rules for the offline snapshot — pure (unit-tested in frontend/tests).
 *
 * The snapshot is JSON on disk. Anything that does not survive JSON exactly
 * (a Set, Map, Date, class instance, function, NaN…) comes back as something
 * else, and a screen that calls `.has()` on what used to be a Set crashes on
 * the next launch. That is what broke the Village Square tab. So:
 *  1. only plain JSON values are ever written;
 *  2. personal, per-member state (unread markers) is never written at all;
 *  3. whatever is read back is filtered with the same rules before use.
 */

// This is a reviewed public-query shape allowlist, not permission for every
// future query beneath a broad root. In particular Square blocks are personal.
export const PERSISTED_ROOTS = new Set(["home", "news", "article", "weather", "discover", "business", "person", "radio", "legal"]);
const LEGAL_PAGES = new Set(["terms", "privacy", "guidelines", "about"]);

export function isPersistableKey(queryKey: unknown): boolean {
  if (!Array.isArray(queryKey) || queryKey.length < 2 || queryKey.length > 5 || !queryKey.every((part) => part === null || (typeof part === "string" && part.length <= 512))) return false;
  const [root, second, third, fourth] = queryKey;
  const length = queryKey.length;
  if (typeof root !== "string" || !PERSISTED_ROOTS.has(root) || typeof second !== "string") return false;
  switch (root) {
    case "home": return length === 2 && ["latest", "trending", "businesses", "people"].includes(second);
    case "news": return length === 2 && ["categories", "breaking"].includes(second) || length === 5 && second === "feed";
    case "discover": return length === 2 && ["categories", "submit-categories"].includes(second) || length === 4 && second === "businesses" || length === 3 && second === "people";
    case "article": return !!second && (length === 2 || length === 4 && ["body", "engagement", "related"].includes(third));
    case "business": return !!second && (length === 2 || length === 3 && third === "extras" || length === 4 && third === "related");
    case "person": return !!second && length === 2;
    case "radio": return length === 2 && second === "schedule";
    case "legal": return length === 2 && LEGAL_PAGES.has(second) || length === 3 && second === "edit" && LEGAL_PAGES.has(third);
    case "weather": return length === 2 && second === "epe-v2" || length === 4 && second === "forecast-v2" && WEATHER_PLACES.some((place) => place.id === third && weatherCoordinates(place) === fourth);
    default: return false;
  }
}

const MAX_DEPTH = 12;

/** True when `value` round-trips through JSON unchanged (plain objects, arrays, strings, finite numbers, booleans, null). */
export function isPlainJson(value: unknown, depth = 0): boolean {
  if (value === null) return true;
  switch (typeof value) {
    case "string":
    case "boolean":
      return true;
    case "number":
      return Number.isFinite(value);
    case "object": {
      if (depth > MAX_DEPTH) return false;
      if (Array.isArray(value)) return value.every((item) => isPlainJson(item, depth + 1));
      const proto = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) return false; // Set, Map, Date, class instances
      for (const key of Object.keys(value as Record<string, unknown>)) {
        const item = (value as Record<string, unknown>)[key];
        if (item === undefined) continue; // dropped by JSON, harmless
        if (!isPlainJson(item, depth + 1)) return false;
      }
      return true;
    }
    default:
      return false; // undefined at the top level, functions, symbols, bigint
  }
}

type SnapshotQuery = { queryKey?: unknown; state?: { data?: unknown; status?: unknown } };

/** Keeps only restorable queries from a snapshot read from disk (never throws). */
export function sanitizeSnapshotQueries<T extends SnapshotQuery>(queries: unknown): T[] {
  if (!Array.isArray(queries)) return [];
  return (queries as T[]).filter((query) => {
    if (!query || typeof query !== "object" || !query.state || typeof query.state !== "object") return false;
    if (!isPersistableKey(query.queryKey)) return false;
    if (query.state.status !== "success" || query.state.data === undefined) return false;
    return isPlainJson(query.state.data);
  });
}
