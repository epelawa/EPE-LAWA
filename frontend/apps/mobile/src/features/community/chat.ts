/**
 * Pure Village Square chat helpers (no React Native / Expo imports so they are
 * unit-testable): day separators, quote-replies, link & @mention segments,
 * "hot" detection, live-post merging and feed sort options.
 */
import type { SquarePost, SquareThread } from "./types";

const LAGOS = "Africa/Lagos";
const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: LAGOS, year: "numeric", month: "2-digit", day: "2-digit" });

/** yyyy-mm-dd in Lagos time. */
export function lagosDayKey(iso: string | Date): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  return Number.isNaN(date.getTime()) ? "" : dayFmt.format(date);
}

/** "Today", "Yesterday", weekday within a week, else "12 Mar 2026". */
export function daySeparatorLabel(iso: string, now = new Date()): string {
  const key = lagosDayKey(iso);
  if (!key) return "";
  const today = lagosDayKey(now);
  const yesterday = lagosDayKey(new Date(now.getTime() - 86_400_000));
  if (key === today) return "Today";
  if (key === yesterday) return "Yesterday";
  const date = new Date(iso);
  const ageDays = (now.getTime() - date.getTime()) / 86_400_000;
  if (ageDays < 7 && ageDays > 0) return new Intl.DateTimeFormat("en-NG", { timeZone: LAGOS, weekday: "long" }).format(date);
  return new Intl.DateTimeFormat("en-NG", { timeZone: LAGOS, day: "numeric", month: "short", year: "numeric" }).format(date);
}

export type ChatItem = { kind: "day"; key: string; label: string } | { kind: "post"; key: string; post: SquarePost; grouped: boolean };

/** Interleave day separators and mark consecutive messages by the same author within 5 minutes as grouped. */
export function withDaySeparators(posts: SquarePost[], now = new Date()): ChatItem[] {
  const out: ChatItem[] = [];
  let lastDay = "";
  let previous: SquarePost | null = null;
  for (const post of posts) {
    const day = lagosDayKey(post.created_at);
    if (day && day !== lastDay) {
      out.push({ kind: "day", key: `day-${day}`, label: daySeparatorLabel(post.created_at, now) });
      lastDay = day;
      previous = null;
    }
    const grouped = Boolean(
      previous && previous.author_id && previous.author_id === post.author_id && new Date(post.created_at).getTime() - new Date(previous.created_at).getTime() < 5 * 60_000,
    );
    out.push({ kind: "post", key: post.id, post, grouped });
    previous = post;
  }
  return out;
}

/** "> Ada: first 140 chars…" + blank line, ready to prepend to the composer. */
export function buildQuote(author: string, body: string): string {
  const flat = body
    .split("\n")
    .filter((line) => !line.startsWith(">"))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  const short = flat.length > 140 ? `${flat.slice(0, 139).trimEnd()}…` : flat;
  return `> ${author}: ${short}\n\n`;
}

/** Split a body into the quoted lines (rendered as a quote card) and the rest. */
export function splitQuote(body: string): { quote: string | null; text: string } {
  const lines = body.split("\n");
  const quoted: string[] = [];
  let i = 0;
  while (i < lines.length && lines[i]!.startsWith(">")) {
    quoted.push(lines[i]!.replace(/^>\s?/, ""));
    i += 1;
  }
  if (!quoted.length) return { quote: null, text: body };
  return { quote: quoted.join("\n").trim() || null, text: lines.slice(i).join("\n").replace(/^\n+/, "") };
}

export type Segment = { type: "text" | "link" | "mention"; value: string };
const TOKEN = /(https?:\/\/[^\s<>()]+[^\s<>().,!?;:'"])|(@[a-z0-9_]{3,24})\b/gi;

/** Links (http/https only) and @handles become tappable segments; everything else stays text. */
export function segmentBody(text: string): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  for (const match of text.matchAll(TOKEN)) {
    const index = match.index ?? 0;
    // An @ inside an email address (ade@example.com) is not a mention.
    if (match[2] && index > 0 && /[A-Za-z0-9._%+-]/.test(text[index - 1]!)) continue;
    if (index > last) out.push({ type: "text", value: text.slice(last, index) });
    out.push({ type: match[1] ? "link" : "mention", value: match[0] });
    last = index + match[0].length;
  }
  if (last < text.length) out.push({ type: "text", value: text.slice(last) });
  return out.length ? out : [{ type: "text", value: text }];
}

/** Busy and recent: 5+ replies and activity within two hours. */
export function isHot(thread: Pick<SquareThread, "post_count" | "last_activity_at">, now = Date.now()): boolean {
  const replies = Math.max(0, (thread.post_count ?? 1) - 1);
  const at = thread.last_activity_at ? new Date(thread.last_activity_at).getTime() : 0;
  return replies >= 5 && now - at < 2 * 3_600_000;
}

/** Add a live post once, in time order (realtime may race the composer's own refetch). */
export function mergePost(posts: SquarePost[], incoming: SquarePost): SquarePost[] {
  if (posts.some((p) => p.id === incoming.id)) return posts;
  return [...posts, incoming].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
}

export const SQUARE_SORTS = [
  { value: "active", label: "Active" },
  { value: "newest", label: "Newest" },
  { value: "replies", label: "Most replies" },
] as const;
export type SquareSort = (typeof SQUARE_SORTS)[number]["value"];

/** Search text safe for a PostgREST ilike pattern: strips wildcards and commas/parentheses. */
export function cleanSearch(raw: string): string {
  return raw.replace(/[%_\\,()*]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

/** Poll percentages that always sum to 100 (largest remainder). */
export function pollPercents(counts: number[]): number[] {
  const total = counts.reduce((sum, n) => sum + Math.max(0, n), 0);
  if (!total) return counts.map(() => 0);
  const raw = counts.map((n) => (Math.max(0, n) * 100) / total);
  const floors = raw.map(Math.floor);
  let left = 100 - floors.reduce((a, b) => a + b, 0);
  const order = raw.map((value, i) => ({ i, rest: value - Math.floor(value) })).sort((a, b) => b.rest - a.rest);
  for (const { i } of order) {
    if (left <= 0) break;
    floors[i]! += 1;
    left -= 1;
  }
  return floors;
}

/**
 * The feed's pages as one clean list, whatever the cache holds: skips
 * malformed rows, and drops repeats (offset pages shift while people reply,
 * so the same discussion can arrive on two pages).
 */
export function feedThreads(pages: unknown): SquareThread[] {
  if (!Array.isArray(pages)) return [];
  const seen = new Set<string>();
  const out: SquareThread[] = [];
  for (const page of pages) {
    if (!Array.isArray(page)) continue;
    for (const row of page as Partial<SquareThread>[]) {
      if (!row || typeof row !== "object") continue;
      if (typeof row.id !== "string" || typeof row.slug !== "string" || !row.slug || typeof row.title !== "string") continue;
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      out.push(row as SquareThread);
    }
  }
  return out;
}

/** Unread discussion ids as a Set, from whatever the query holds (array today; tolerant of anything else). */
export function unreadSet(data: unknown): Set<string> {
  return new Set(Array.isArray(data) ? data.filter((id): id is string => typeof id === "string") : []);
}

/** A thread's posts with malformed entries and repeats removed (never throws). */
export function safePosts(posts: unknown): SquarePost[] {
  if (!Array.isArray(posts)) return [];
  const seen = new Set<string>();
  return (posts as Partial<SquarePost>[]).filter((post): post is SquarePost => {
    if (!post || typeof post !== "object" || typeof post.id !== "string" || seen.has(post.id)) return false;
    if (typeof post.body !== "string" || typeof post.created_at !== "string") return false;
    if (!post.author || typeof post.author !== "object" || typeof post.author.name !== "string") return false;
    seen.add(post.id);
    return true;
  });
}
