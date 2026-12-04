/**
 * Pure helpers for on-device reading habits (no Expo imports — unit-tested).
 */

export type Positions = Record<string, { y: number; at: number }>;

const MAX_POSITIONS = 60;
const MAX_DAYS = 120;
const MAX_SEARCHES = 8;

/** Lagos calendar day (UTC+1, no DST) as YYYY-MM-DD. */
export function lagosDay(at = Date.now()): string {
  return new Date(at + 60 * 60_000).toISOString().slice(0, 10);
}

export function rememberPosition(positions: Positions, slug: string, y: number, at = Date.now()): Positions {
  const next: Positions = { ...positions };
  if (y < 300) delete next[slug];
  else next[slug] = { y: Math.round(y), at };
  const keys = Object.keys(next).sort((a, b) => next[b]!.at - next[a]!.at);
  for (const key of keys.slice(MAX_POSITIONS)) delete next[key];
  return next;
}

export function addDay(days: string[], day = lagosDay()): string[] {
  if (days[0] === day) return days;
  return [day, ...days.filter((d) => d !== day)].sort().reverse().slice(0, MAX_DAYS);
}

/** Consecutive days read, ending today (or yesterday, so the streak survives until tonight). */
export function streak(days: string[], today = lagosDay()): number {
  const set = new Set(days);
  const step = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  let cursor = set.has(today) ? today : step(today);
  let count = 0;
  while (set.has(cursor)) {
    count += 1;
    cursor = step(cursor);
  }
  return count;
}

export function daysThisWeek(days: string[], today = lagosDay()): number {
  const from = Date.parse(`${today}T00:00:00Z`) - 6 * 86_400_000;
  return days.filter((d) => Date.parse(`${d}T00:00:00Z`) >= from).length;
}

export function addSearch(searches: string[], term: string): string[] {
  const clean = term.replace(/\s+/g, " ").trim().slice(0, 60);
  if (clean.length < 2) return searches;
  return [clean, ...searches.filter((s) => s.toLowerCase() !== clean.toLowerCase())].slice(0, MAX_SEARCHES);
}

export function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

/** Lower-case, accent-free text so "Ìtàn" matches "itan". */
export function foldText(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** On-device search across saved / recently read stories (title, summary, section). */
export function filterLibrary<T extends { title: string; summary?: string | null; category_label?: string | null }>(items: T[], query: string): T[] {
  const words = foldText(query).split(/\s+/).filter(Boolean);
  if (!words.length) return items;
  return items.filter((item) => {
    const haystack = foldText(`${item.title} ${item.summary ?? ""} ${item.category_label ?? ""}`);
    return words.every((word) => haystack.includes(word));
  });
}
