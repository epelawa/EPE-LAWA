/**
 * Pure helpers for the Square list (no React Native imports, so they can be
 * tested on their own): filter chips, search matching and highlighting, the
 * little type icon in a preview, compact member counts.
 */
import type { InboxRow } from "./api";

export type InboxFilter = "all" | "unread" | "mentions" | "personal" | "groups";

export const INBOX_FILTERS: ReadonlyArray<{ key: InboxFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "unread", label: "Unread" },
  { key: "mentions", label: "Mentions" },
  { key: "personal", label: "Personal" },
  { key: "groups", label: "Groups" },
];

/** Most chats you can pin to the top of the list (like WhatsApp's 3, a little roomier). */
export const PIN_LIMIT = 5;

export function matchesFilter(row: InboxRow, filter: InboxFilter): boolean {
  switch (filter) {
    case "unread": return row.unread > 0;
    case "mentions": return row.mentioned;
    case "personal": return row.kind === "dm" || row.kind === "saved";
    case "groups": return row.kind === "group" || row.kind === "channel" || row.kind === "general";
    default: return true;
  }
}

/** How many chats each chip would show (archived and hidden locked chats left out). */
export function filterCounts(rows: InboxRow[]): Record<InboxFilter, number> {
  const counts: Record<InboxFilter, number> = { all: 0, unread: 0, mentions: 0, personal: 0, groups: 0 };
  for (const row of rows) {
    for (const { key } of INBOX_FILTERS) if (matchesFilter(row, key)) counts[key] += 1;
  }
  return counts;
}

/** Search: the chat name, the last message, or the person's @handle. */
export function rowMatches(row: InboxRow, needle: string): boolean {
  const q = needle.trim().toLowerCase().replace(/^@/, "");
  if (!q) return true;
  return row.title.toLowerCase().includes(q)
    || (row.last?.body ?? "").toLowerCase().includes(q)
    || (row.peer?.handle ?? "").toLowerCase().includes(q);
}

/** Where the search words sit in a line of text, to show them in bold. */
export function matchRange(text: string, needle: string): [number, number] | null {
  const q = needle.trim().toLowerCase().replace(/^@/, "");
  if (q.length < 1) return null;
  const at = text.toLowerCase().indexOf(q);
  return at < 0 ? null : [at, at + q.length];
}

/** The small icon in front of a preview: from the message kind, or the preview text of an encrypted chat. */
export function previewIcon(kind: string | undefined, body: string | null | undefined): "image-outline" | "videocam-outline" | "mic-outline" | "document-outline" | "location-outline" | "stats-chart-outline" | "happy-outline" | null {
  const text = body ?? "";
  if (kind === "image" || /^Photo(:|$)/.test(text)) return "image-outline";
  if (kind === "video" || /^Video(:|$)/.test(text)) return "videocam-outline";
  if (kind === "voice" || text === "Voice message") return "mic-outline";
  if (kind === "document" || /^Document:/.test(text)) return "document-outline";
  if (kind === "location" || /^Location(:|$)/.test(text)) return "location-outline";
  if (kind === "poll" || /^Poll:/.test(text)) return "stats-chart-outline";
  if (/(^|\s)Sticker$/.test(text)) return "happy-outline";
  return null;
}

/**
 * The preview line for a message, even when its text is empty or it isn't text
 * at all: a photo says "Photo", a voice note "Voice message", and an encrypted
 * message with no readable text says "Encrypted message" (never a blank row).
 */
export function previewBody(kind: string | undefined, body: string | null | undefined, e2ee: boolean): string {
  const text = (body ?? "").replace(/\s+/g, " ").trim();
  if (text) return text;
  if (kind === "image") return "Photo";
  if (kind === "video") return "Video";
  if (kind === "voice") return "Voice message";
  if (kind === "document") return "Document";
  if (kind === "location") return "Location";
  if (kind === "poll") return "Poll";
  return e2ee ? "Encrypted message" : "Message";
}

/** 950 → "950", 1200 → "1.2k", 25000 → "25k". */
export function compactCount(n: number): string {
  if (n < 1000) return String(n);
  const k = n / 1000;
  return `${k >= 10 ? Math.round(k) : Math.round(k * 10) / 10}k`;
}

/** The line under the header: "3 unread chats · 1 mention". */
export function unreadSummary(rows: InboxRow[]): string | null {
  const unread = rows.filter((r) => r.unread > 0 && !r.muted).length;
  const mentions = rows.filter((r) => r.mentioned).length;
  if (!unread && !mentions) return null;
  const parts = [unread ? `${unread} unread ${unread === 1 ? "chat" : "chats"}` : null, mentions ? `${mentions} ${mentions === 1 ? "mention" : "mentions"}` : null];
  return parts.filter(Boolean).join(" · ");
}
