/**
 * Offline search: when the server can't be reached, News and Discover search
 * what this phone already has (everything restored from the offline snapshot
 * plus whatever loaded this session), so a search never just fails offline.
 */
import type { QueryClient } from "@tanstack/react-query";
import { toAppError } from "./errors";

type Item = { id: string } & Record<string, unknown>;

/** True for "no connection" style failures (offline, timeout). */
export function isOfflineFailure(error: unknown): boolean {
  const kind = toAppError(error).kind;
  return kind === "offline" || kind === "timeout";
}

function collect(value: unknown, out: Map<string, Item>, isItem: (v: Record<string, unknown>) => boolean, depth = 0): void {
  if (depth > 6 || value == null) return;
  if (Array.isArray(value)) {
    for (const entry of value) collect(entry, out, isItem, depth + 1);
    return;
  }
  if (typeof value !== "object") return;
  const record = value as Record<string, unknown>;
  if (typeof record.id === "string" && isItem(record)) {
    if (!out.has(record.id)) out.set(record.id, record as Item);
    return;
  }
  for (const nested of Object.values(record)) if (typeof nested === "object") collect(nested, out, isItem, depth + 1);
}

/** Items cached under the given query roots whose text fields contain every word of `query`. */
export function searchCached<T>(client: QueryClient, roots: string[], query: string, fields: string[], isItem: (v: Record<string, unknown>) => boolean, limit = 50): T[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const found = new Map<string, Item>();
  for (const q of client.getQueryCache().getAll()) {
    const root = Array.isArray(q.queryKey) ? q.queryKey[0] : null;
    if (typeof root !== "string" || !roots.includes(root) || q.state.data === undefined) continue;
    collect(q.state.data, found, isItem);
  }
  const hits: T[] = [];
  for (const item of found.values()) {
    const text = fields.map((f) => item[f]).filter((v) => typeof v === "string").join(" ").toLowerCase();
    if (words.every((w) => text.includes(w))) hits.push(item as unknown as T);
    if (hits.length >= limit) break;
  }
  return hits;
}
