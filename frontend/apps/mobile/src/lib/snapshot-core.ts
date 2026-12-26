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

export const PERSISTED_ROOTS = new Set(["home", "news", "article", "weather", "discover", "business", "person", "radio", "square", "thread", "legal"]);

/** `root:second` keys that are personal or short-lived — never kept offline. */
export const NEVER_PERSIST = new Set(["square:unread"]);

export function isPersistableKey(queryKey: unknown): boolean {
  if (!Array.isArray(queryKey)) return false;
  const [root, second, placeId] = queryKey as unknown[];
  // Optional GPS weather queries contain a location even though the forecast is
  // public data. Keep them in memory only, including the legacy query shape.
  if (root === "weather" && (second === "forecast" || second === "forecast-v2") && placeId === "me") return false;
  if (typeof root !== "string" || !PERSISTED_ROOTS.has(root)) return false;
  return !(typeof second === "string" && NEVER_PERSIST.has(`${root}:${second}`));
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
