/** Pure byte-budget rules for the public offline snapshot. No native dependencies. */
export const OFFLINE_SNAPSHOT_MAX_BYTES = 2_500_000;

/** UTF-8 bytes without depending on Node Buffer or a native TextEncoder polyfill. */
export function utf8Bytes(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length &&
      text.charCodeAt(i + 1) >= 0xdc00 && text.charCodeAt(i + 1) <= 0xdfff) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

type DatedQuery = { state: { dataUpdatedAt: number } };

/**
 * Prefer newer reads, but skip a read that cannot fit so smaller reads survive.
 * Includes the exact JSON envelope and comma overhead; even one query must fit.
 * The caller still owns the successful-public/plain-JSON allowlist.
 */
export function boundedOfflineSnapshot<T extends DatedQuery>(
  queries: readonly T[],
  identity: { savedAt: number; version: string },
  maxBytes = OFFLINE_SNAPSHOT_MAX_BYTES,
): { savedAt: number; version: string; state: { mutations: never[]; queries: T[] } } | null {
  const snapshot = { ...identity, state: { mutations: [] as never[], queries: [] as T[] } };
  let bytes = utf8Bytes(JSON.stringify(snapshot));
  if (!Number.isFinite(maxBytes) || bytes > maxBytes) return null;
  for (const query of [...queries].sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)) {
    // Corrupt/non-serializable metadata must not take down a background save.
    let serialized: string;
    try { serialized = JSON.stringify(query); } catch { continue; }
    const cost = utf8Bytes(serialized) + (snapshot.state.queries.length ? 1 : 0);
    if (bytes + cost > maxBytes) continue;
    snapshot.state.queries.push(query);
    bytes += cost;
  }
  return snapshot.state.queries.length ? snapshot : null;
}
