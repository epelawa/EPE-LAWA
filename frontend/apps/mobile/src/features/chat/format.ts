import type { InboxRow } from "./api";

const timeFormat = new Intl.DateTimeFormat("en-NG", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" });
const dayFormat = new Intl.DateTimeFormat("en-NG", { weekday: "short", timeZone: "Africa/Lagos" });
const dateFormat = new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "short", timeZone: "Africa/Lagos" });
const longDay = new Intl.DateTimeFormat("en-NG", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Lagos" });

export function lagosDay(iso: string | Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date(iso));
}

export function clock(iso: string): string {
  return timeFormat.format(new Date(iso));
}

/** Inbox time: today → 3:04 pm, this week → Tue, older → 4 Mar. */
export function inboxTime(iso: string, now = new Date()): string {
  const day = lagosDay(iso);
  if (day === lagosDay(now)) return clock(iso);
  if (now.getTime() - new Date(iso).getTime() < 6 * 86400_000) return dayFormat.format(new Date(iso));
  return dateFormat.format(new Date(iso));
}

export function dayLabel(iso: string, now = new Date()): string {
  const day = lagosDay(iso);
  if (day === lagosDay(now)) return "Today";
  if (day === lagosDay(new Date(now.getTime() - 86400_000))) return "Yesterday";
  return longDay.format(new Date(iso));
}

export function lastSeen(iso: string | null | undefined, now = Date.now()): string | null {
  if (!iso) return null;
  const ms = now - new Date(iso).getTime();
  if (ms < 90_000) return "online";
  if (ms < 3600_000) return `last seen ${Math.round(ms / 60_000)} min ago`;
  if (lagosDay(iso) === lagosDay(new Date(now))) return `last seen today at ${clock(iso)}`;
  return `last seen ${dateFormat.format(new Date(iso))}`;
}

export function badgeText(count: number): string {
  return count > 99 ? "99+" : String(count);
}

/** General Group first, then pinned (newest pin first), then latest activity. */
export function sortInbox(rows: InboxRow[]): InboxRow[] {
  return [...rows].sort((a, b) => {
    if ((a.kind === "general") !== (b.kind === "general")) return a.kind === "general" ? -1 : 1;
    if (Boolean(a.pinned_at) !== Boolean(b.pinned_at)) return a.pinned_at ? -1 : 1;
    if (a.pinned_at && b.pinned_at && a.pinned_at !== b.pinned_at) return a.pinned_at > b.pinned_at ? -1 : 1;
    return a.last_message_at > b.last_message_at ? -1 : a.last_message_at < b.last_message_at ? 1 : 0;
  });
}

const URL_RE = /\bhttps?:\/\/[^\s<>"']+/i;
export function firstUrl(text: string | undefined): string | null {
  const match = text ? URL_RE.exec(text) : null;
  return match ? match[0].replace(/[).,!?]+$/, "") : null;
}

export type Segment = { type: "text" | "link" | "mention" | "everyone"; value: string };
const TOKEN = /(https?:\/\/[^\s<>"']+|@[a-z0-9_]{3,24})/gi;
/** "@all" and "@everyone" mention the whole chat; they are never a member's username. */
export const EVERYONE = /^@(all|everyone)$/i;
export function mentionsEveryone(text: string): boolean {
  return /(^|\s)@(all|everyone)(?![a-z0-9_])/i.test(text);
}
export function segments(text: string): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  for (const match of text.matchAll(TOKEN)) {
    const index = match.index ?? 0;
    if (index > last) out.push({ type: "text", value: text.slice(last, index) });
    out.push({ type: match[0].startsWith("@") ? (EVERYONE.test(match[0]) ? "everyone" : "mention") : "link", value: match[0] });
    last = index + match[0].length;
  }
  if (last < text.length) out.push({ type: "text", value: text.slice(last) });
  return out;
}
