/**
 * On-device reading habits: reading positions (resume where you left off),
 * days read (streak), recent News searches and the last "What's new" version
 * seen. Pure helpers are exported for tests; persistence uses src/lib/storage.
 * Nothing here leaves the phone.
 */
import { readJson, writeJson } from "../../lib/storage";
import { addDay, addSearch, rememberPosition, strings, type Positions } from "./habits-core";

export * from "./habits-core";

export const POSITIONS_FILE = "reading-positions.v1";
export const DAYS_FILE = "reading-days.v1";
export const SEARCHES_FILE = "news-searches.v1";

// --- persistence -----------------------------------------------------------

export async function loadPositions(): Promise<Positions> {
  const raw = await readJson<Positions>(POSITIONS_FILE, {});
  return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
}

export async function savePosition(slug: string, y: number): Promise<void> {
  await writeJson(POSITIONS_FILE, rememberPosition(await loadPositions(), slug, y));
}

export async function recordReadingDay(): Promise<void> {
  const days = strings(await readJson<unknown>(DAYS_FILE, []));
  const next = addDay(days);
  if (next !== days) await writeJson(DAYS_FILE, next);
}

export async function loadReadingDays(): Promise<string[]> {
  return strings(await readJson<unknown>(DAYS_FILE, []));
}

export async function loadSearches(): Promise<string[]> {
  return strings(await readJson<unknown>(SEARCHES_FILE, []));
}

export async function saveSearch(term: string): Promise<string[]> {
  const next = addSearch(await loadSearches(), term);
  await writeJson(SEARCHES_FILE, next);
  return next;
}

export async function clearSearches(): Promise<void> {
  await writeJson(SEARCHES_FILE, []);
}

