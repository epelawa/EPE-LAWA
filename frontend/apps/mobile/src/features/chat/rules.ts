/**
 * Small, pure chat rules with no app or network imports, so they can be
 * tested on their own: send ids, re-send requests, offline prefetch, phone
 * numbers and recent emoji. The feature modules re-export them.
 */
import type { EnvelopeAsk, InboxRow } from "./api";

/** How long before this phone asks again for a message it can't read. */
export const RESEND_ASK_AGAIN_MS = 6 * 60 * 60 * 1000;
export const RECENT_MAX = 32;

/**
 * A stable UUID for a local message id ("local-<time>-<random>"): every retry of
 * the same queued message sends the same id, even after the app restarts.
 * Four FNV-1a passes with different seeds give 128 bits, shaped as a v4 UUID.
 */
export function clientUuid(localId: string): string {
  const words: string[] = [];
  for (const seed of [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b]) {
    let h = seed >>> 0;
    for (let i = 0; i < localId.length; i += 1) {
      h ^= localId.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d) >>> 0;
    h ^= h >>> 12;
    words.push((h >>> 0).toString(16).padStart(8, "0"));
  }
  const hex = words.join("");
  const variant = ((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** The ids to ask for now: never asked from this phone, or asked a while ago. */
export function idsToAsk(ids: string[], history: Record<string, number>, now = Date.now()): string[] {
  return [...new Set(ids)].filter((id) => !history[id] || now - history[id]! >= RESEND_ASK_AGAIN_MS).slice(0, 100);
}

/** Group requests by message: one sealing per message, for all the phones that asked. */
export function groupAsks(asks: Pick<EnvelopeAsk, "message_id" | "conversation_id" | "user_id" | "device_id">[]): { messageId: string; conversationId: string; targets: { u: string; d: number }[] }[] {
  const out = new Map<string, { messageId: string; conversationId: string; targets: { u: string; d: number }[] }>();
  for (const ask of asks) {
    const entry = out.get(ask.message_id) ?? { messageId: ask.message_id, conversationId: ask.conversation_id, targets: [] };
    if (!entry.targets.some((t) => t.u === ask.user_id && t.d === ask.device_id)) entry.targets.push({ u: ask.user_id, d: ask.device_id });
    out.set(ask.message_id, entry);
  }
  return [...out.values()];
}

/** Which chats to refresh: the top of the list, only those with news (or never kept here). */
export function chatsToPrefetch(rows: InboxRow[], kept: Set<string>, limit = 6): InboxRow[] {
  return rows
    .filter((row) => !row.archived && !row.locked && !row.disabled && row.last && (row.unread > 0 || !kept.has(row.id)))
    .slice(0, limit);
}

/**
 * One number, one form: international digits without "+" (Nigeria by default).
 * Handles "+234 803 …", "00234…", "0803…", "803…" (10 digits), and the common
 * "+234 0803…" (the trunk 0 kept after the country code).
 */
export function normalisePhone(raw: string): string | null {
  let digits = raw.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  else if (digits.startsWith("00")) digits = digits.slice(2);
  else if (digits.startsWith("0") && digits.length === 11) digits = `234${digits.slice(1)}`;
  else if (/^[789]\d{9}$/.test(digits)) digits = `234${digits}`;
  digits = digits.replace(/\+/g, "");
  if (/^2340\d{10}$/.test(digits)) digits = `234${digits.slice(4)}`;
  if (!/^\d{8,15}$/.test(digits)) return null;
  // A Nigerian number is 234 + 10 digits; anything else under 234 is a typo.
  if (digits.startsWith("234") && digits.length !== 13) return null;
  return digits;
}

/** Most recent first, no repeats, at most `max`. */
export function pushRecent(list: string[], emoji: string, max = RECENT_MAX): string[] {
  return [emoji, ...list.filter((e) => e !== emoji)].slice(0, max);
}
