/**
 * Map AI conversation history — pure helpers (no Expo imports, unit-tested).
 * Conversations live only on this phone. Location is never part of a saved
 * conversation; only the questions and the answers the server returned.
 */
import type { AssistantReply } from "./types";

export type ChatMessage = { role: "user"; text: string } | { role: "assistant"; text: string; reply: AssistantReply | null };
export type Conversation = { id: string; title: string; updatedAt: number; messages: ChatMessage[] };

export const MAX_CONVERSATIONS = 30;
export const MAX_SAVED_MESSAGES = 24;

/** First question, tidied to ~60 characters. */
export function titleFor(messages: ChatMessage[]): string {
  const first = messages.find((m) => m.role === "user")?.text.replace(/\s+/g, " ").trim() ?? "";
  if (!first) return "New conversation";
  return first.length > 60 ? `${first.slice(0, 59).trimEnd()}…` : first;
}

/** Insert or replace a conversation, newest first, capped in count and length. Empty chats are never saved. */
export function upsertConversation(list: Conversation[], id: string, messages: ChatMessage[], now = Date.now()): Conversation[] {
  const rest = list.filter((c) => c.id !== id);
  if (!messages.some((m) => m.role === "user")) return rest;
  const entry: Conversation = { id, title: titleFor(messages), updatedAt: now, messages: messages.slice(-MAX_SAVED_MESSAGES) };
  return [entry, ...rest].slice(0, MAX_CONVERSATIONS);
}

/** Drop anything malformed read back from disk. */
export function sanitizeConversations(value: unknown): Conversation[] {
  if (!Array.isArray(value)) return [];
  const out: Conversation[] = [];
  for (const item of value) {
    const c = item as Partial<Conversation> | null;
    if (!c || typeof c.id !== "string" || !Array.isArray(c.messages)) continue;
    const messages = c.messages.filter(
      (m): m is ChatMessage => Boolean(m) && (m.role === "user" || m.role === "assistant") && typeof m.text === "string",
    );
    if (!messages.length) continue;
    out.push({ id: c.id, title: typeof c.title === "string" ? c.title : titleFor(messages), updatedAt: typeof c.updatedAt === "number" ? c.updatedAt : 0, messages });
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_CONVERSATIONS);
}

/** "Today" / "Yesterday" / "Earlier" buckets for the history list. */
export function historyBucket(updatedAt: number, now = Date.now()): "Today" | "Yesterday" | "This week" | "Earlier" {
  const day = 86_400_000;
  const startToday = new Date(now);
  startToday.setHours(0, 0, 0, 0);
  const t = startToday.getTime();
  if (updatedAt >= t) return "Today";
  if (updatedAt >= t - day) return "Yesterday";
  if (updatedAt >= t - 6 * day) return "This week";
  return "Earlier";
}

/** Plain-text version of an answer for copying, sharing or reading aloud. */
export function answerText(message: ChatMessage): string {
  if (message.role !== "assistant") return message.text;
  const reply = message.reply;
  const lines = [message.text.trim()];
  if (reply?.options.length) for (const o of reply.options) lines.push(`• ${[o.mode, o.cost, o.time].filter(Boolean).join(" · ")}${o.note ? ` — ${o.note}` : ""}`);
  if (reply?.places.length) lines.push(`Places: ${reply.places.map((p) => p.name).join(", ")}`);
  return lines.filter(Boolean).join("\n");
}

export function newConversationId(now = Date.now()): string {
  return `c${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}
