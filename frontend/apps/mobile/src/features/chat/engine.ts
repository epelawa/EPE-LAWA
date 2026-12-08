/**
 * Turns server rows into readable messages and sends content in the right shape.
 *
 * End-to-end encrypted chats: the server only has per-device envelopes. Each
 * envelope can be decrypted exactly once (the ratchet moves on), so the
 * plaintext is kept in a sealed per-chat document on this phone. Messages this
 * phone sent are stored the same way at send time (there's no envelope for
 * the sending device).
 */
import {
  editRaw, fetchMessage, plainContent, sendRaw, type ChatContent, type ChatInfo, type MediaRef, type ServerMessage,
} from "./api";
import { cachedDeviceId, decryptEnvelope, encryptFor, retireDevice } from "./crypto/e2ee";
import { readSealed, removeSealed, writeSealed } from "./crypto/vault";
import { clearMediaCache, serverMedia } from "./media";
import { clearDrafts } from "./drafts";
import { clearFormDrafts } from "../../lib/form-drafts";
import { clearSnapshots, dropSnapshot } from "./snapshot";
import { withDeadline, yieldToUi } from "../../lib/with-timeout";

export type MessageState = "sent" | "pending" | "failed" | "locked";
export type UiMessage = ServerMessage & { content: ChatContent | null; state: MessageState; localId?: string };

type Entry = { c: ChatContent; e: string | null };
type Cache = Record<string, Entry>;

const caches = new Map<string, Cache>();
const loading = new Map<string, Promise<Cache>>();
const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
const docName = (conversationId: string) => `msgs-${conversationId}`;
/** Reading the sealed copy is a file read + native AES: seconds at worst, never forever. */
const CACHE_DEADLINE_MS = 8_000;
/** One envelope; a slow one must not hold up the whole page. */
const DECRYPT_DEADLINE_MS = 6_000;

/**
 * The readable copy of one encrypted chat. A failed or stuck read is forgotten,
 * so the next open tries again instead of waiting on the same dead promise
 * (that stuck promise used to keep a chat on its loading skeleton until the app
 * was closed).
 */
function cacheFor(conversationId: string): Promise<Cache> {
  const ready = caches.get(conversationId);
  if (ready) return Promise.resolve(ready);
  let job = loading.get(conversationId);
  if (!job) {
    const read = withDeadline(readSealed<Cache>(docName(conversationId), {}), CACHE_DEADLINE_MS, "chat_cache_read");
    job = read.then(
      (value) => {
        const cache = caches.get(conversationId) ?? (value && typeof value === "object" ? value : {});
        caches.set(conversationId, cache);
        if (loading.get(conversationId) === job) loading.delete(conversationId);
        return cache;
      },
      (error: unknown) => {
        if (loading.get(conversationId) === job) loading.delete(conversationId);
        throw error;
      },
    );
    loading.set(conversationId, job);
  }
  return job;
}

function scheduleSave(conversationId: string): void {
  const previous = saveTimers.get(conversationId);
  if (previous) clearTimeout(previous);
  saveTimers.set(conversationId, setTimeout(() => {
    saveTimers.delete(conversationId);
    const cache = caches.get(conversationId);
    if (cache) void writeSealed(docName(conversationId), cache).catch(() => undefined);
  }, 400));
}

function isContent(value: unknown): value is ChatContent {
  return Boolean(value) && typeof value === "object" && typeof (value as { t?: unknown }).t === "string";
}

/** Keeps a readable copy of a message (sending, forwarding, local edits). */
export async function remember(conversationId: string, messageId: string, content: ChatContent, editedAt: string | null = null): Promise<void> {
  const cache = await cacheFor(conversationId);
  cache[messageId] = { c: content, e: editedAt };
  scheduleSave(conversationId);
}

export async function forget(conversationId: string, messageIds: string[]): Promise<void> {
  const cache = await cacheFor(conversationId);
  for (const id of messageIds) delete cache[id];
  scheduleSave(conversationId);
}

/** Server rows (newest first) → readable messages (newest first). */
export async function resolveMessages(userId: string, info: Pick<ChatInfo, "id" | "e2ee">, rows: ServerMessage[]): Promise<UiMessage[]> {
  if (!info.e2ee) return rows.map((row) => ({ ...row, content: row.deleted ? null : plainContent(row), state: "sent" as const }));
  const cache = await cacheFor(info.id);
  let changed = false;
  const out = new Map<string, UiMessage>();
  // Oldest first: ratchet order.
  for (const row of [...rows].reverse()) {
    if (row.deleted) {
      if (cache[row.id]) { delete cache[row.id]; changed = true; }
      out.set(row.id, { ...row, content: null, state: "sent" });
      continue;
    }
    if (row.kind === "system") {
      out.set(row.id, { ...row, content: plainContent({ ...row, kind: "system" }), state: "sent" });
      continue;
    }
    const cached = cache[row.id];
    const fresh = cached && (cached.e ?? null) === (row.edited_at ?? null);
    if (fresh || (cached && !row.envelope)) {
      out.set(row.id, { ...row, content: cached.c, state: "sent" });
      continue;
    }
    if (row.envelope && row.sender_id && row.sender_device != null) {
      await yieldToUi();
      // An envelope opens only once (the ratchet moves on), so the plaintext is kept even
      // when it arrives after the deadline: the next refresh then shows it from the cache.
      const editedAt = row.edited_at ?? null;
      const job = decryptEnvelope(userId, row.sender_id, row.sender_device, row.envelope).then((plain) => {
        if (isContent(plain)) {
          cache[row.id] = { c: plain, e: editedAt };
          scheduleSave(info.id);
        }
        return plain;
      });
      try {
        const plain = await withDeadline(job, DECRYPT_DEADLINE_MS, "chat_decrypt");
        if (isContent(plain)) {
          changed = true;
          out.set(row.id, { ...row, content: plain, state: "sent" });
          continue;
        }
      } catch {
        // Fall through: an older copy, or a locked bubble.
      }
    }
    out.set(row.id, { ...row, content: cached?.c ?? null, state: cached ? "sent" : "locked" });
  }
  if (changed) scheduleSave(info.id);
  return rows.map((row) => out.get(row.id)!).filter(Boolean);
}

export type SendOptions = { replyTo?: string | null; forwarded?: boolean; mentions?: string[]; clientId?: string | null };

function memberIds(info: ChatInfo): string[] {
  return (info.members ?? []).map((m) => m.user_id);
}

function plainShape(content: ChatContent): { kind: string; body: string | null; media: MediaRef | null; payload: Record<string, unknown> | null } {
  const payload: Record<string, unknown> = {};
  if (content.reply) payload.reply = content.reply;
  if (content.link) payload.link = content.link;
  if (content.location) payload.location = content.location;
  if (content.share) payload.share = content.share;
  if (content.sticker) payload.sticker = content.sticker;
  if (content.poll) Object.assign(payload, { question: content.poll.question, options: content.poll.options, multi: Boolean(content.poll.multi) });
  return {
    kind: content.t, body: content.body?.trim() ? content.body.trim() : null,
    media: content.media ? serverMedia(content.media, false) : null,
    payload: Object.keys(payload).length ? payload : null,
  };
}

export async function sendContent(userId: string, info: ChatInfo, content: ChatContent, options: SendOptions = {}): Promise<{ id: string; created_at: string }> {
  if (!info.e2ee) {
    const shape = plainShape(content);
    return sendRaw(info.id, { ...shape, replyTo: options.replyTo, forwarded: options.forwarded, mentions: options.mentions, clientId: options.clientId });
  }
  const envelopes = await encryptFor(userId, memberIds(info), content);
  const result = await sendRaw(info.id, {
    kind: "e2ee", body: null,
    media: content.media ? serverMedia(content.media, true) : null,
    payload: content.poll ? { poll: { options: content.poll.options.length, multi: Boolean(content.poll.multi) } } : null,
    replyTo: options.replyTo, forwarded: options.forwarded, mentions: options.mentions,
    envelopes, device: await cachedDeviceId(), clientId: options.clientId,
  });
  await remember(info.id, result.id, content);
  return result;
}

export async function editContent(userId: string, info: ChatInfo, messageId: string, content: ChatContent): Promise<void> {
  if (!info.e2ee) {
    await editRaw(messageId, content.body ?? "", null);
    return;
  }
  const envelopes = await encryptFor(userId, memberIds(info), content);
  await editRaw(messageId, null, envelopes);
  await remember(info.id, messageId, content, "local");
}

/** Local search over decrypted messages of every E2EE chat this phone has opened. */
export async function searchLocal(conversationIds: string[], query: string): Promise<{ conversationId: string; messageId: string; content: ChatContent }[]> {
  const needle = query.trim().toLowerCase();
  if (needle.length < 2) return [];
  const hits: { conversationId: string; messageId: string; content: ChatContent }[] = [];
  for (const id of conversationIds) {
    const cache = await cacheFor(id).catch(() => null);
    if (!cache) continue;
    for (const [messageId, entry] of Object.entries(cache)) {
      const text = [entry.c.body, entry.c.media?.name, entry.c.poll?.question, entry.c.share?.title, entry.c.location?.label].filter(Boolean).join(" ").toLowerCase();
      if (text.includes(needle)) hits.push({ conversationId: id, messageId, content: entry.c });
      if (hits.length >= 100) return hits;
    }
  }
  return hits;
}

/** Readable preview of a cached encrypted message (inbox rows). */
export async function cachedPreview(conversationId: string, messageId: string): Promise<ChatContent | null> {
  const cache = await cacheFor(conversationId).catch(() => null);
  return cache?.[messageId]?.c ?? null;
}

/**
 * An inbox preview that isn't on this phone yet (the chat hasn't been opened
 * since the message came): fetch that one message, open it and keep it, so the
 * inbox (and the chat later) show the real text instead of "Encrypted message".
 * Each message is tried once per app run.
 */
const previewTried = new Set<string>();
export async function previewByFetch(userId: string, conversationId: string, messageId: string): Promise<ChatContent | null> {
  if (previewTried.has(messageId)) return null;
  previewTried.add(messageId);
  const device = await cachedDeviceId();
  if (device == null) return null;
  const row = await withDeadline(fetchMessage(messageId, device), 8_000, "chat_preview").catch(() => null);
  if (!row || row.deleted) return null;
  const [message] = await resolveMessages(userId, { id: conversationId, e2ee: true }, [row]).catch(() => []);
  return message?.state === "sent" ? message.content : null;
}

export function dropConversation(conversationId: string): void {
  caches.delete(conversationId);
  removeSealed(docName(conversationId));
  dropSnapshot(conversationId);
}

/** Sign-out and account deletion: remove keys, plaintext and downloaded media from this phone. */
export async function wipeChatsOnDevice(): Promise<void> {
  for (const timer of saveTimers.values()) clearTimeout(timer);
  saveTimers.clear();
  caches.clear();
  loading.clear();
  clearSnapshots();
  clearDrafts();
  clearFormDrafts();
  await retireDevice().catch(() => undefined);
  clearMediaCache();
}
