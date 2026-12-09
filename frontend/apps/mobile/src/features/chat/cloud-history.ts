/**
 * Cloud history for encrypted chats (T135, migration 20270129091000).
 *
 * Each encrypted message is also uploaded once, sealed (AES-256-GCM) with the
 * chat's history key. Epe Lawa keeps that key and hands it only to current
 * members, so a new phone, a reinstalled app or a phone that signed out shows
 * the whole history at once, with no other phone needing to be online.
 * The per-device envelopes still work exactly as before; this is the
 * fallback when a phone has no envelope for a message.
 */
import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync } from "expo-crypto";
import { supabase } from "../../lib/supabase";
import { fromBase64, toBase64, utf8Decode, utf8Encode } from "./crypto/bytes";
import type { ChatContent } from "./api";

const keys = new Map<string, Promise<AESEncryptionKey>>();
/** Back-fill is checked once per chat per app session. */
const backfilled = new Set<string>();

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase().rpc(name, args);
  if (error) throw error;
  return data as T;
}

function keyFor(conversationId: string): Promise<AESEncryptionKey> {
  let job = keys.get(conversationId);
  if (!job) {
    job = rpc<string>("chat_history_key", { p_conversation: conversationId }).then((raw) => AESEncryptionKey.import(raw, "base64"));
    job.catch(() => keys.delete(conversationId));
    keys.set(conversationId, job);
  }
  return job;
}

function isContent(value: unknown): value is ChatContent {
  return Boolean(value) && typeof value === "object" && typeof (value as { t?: unknown }).t === "string";
}

async function seal(conversationId: string, content: ChatContent): Promise<string> {
  const sealed = await aesEncryptAsync(utf8Encode(JSON.stringify(content)), await keyFor(conversationId));
  return toBase64(await sealed.combined("bytes"));
}

async function open(conversationId: string, sealed: string): Promise<ChatContent | null> {
  try {
    const plain = await aesDecryptAsync(AESSealedData.fromCombined(fromBase64(sealed)), await keyFor(conversationId), { output: "bytes" });
    const value = JSON.parse(utf8Decode(plain)) as unknown;
    return isContent(value) ? value : null;
  } catch {
    return null;
  }
}

/** Upload (or, after an edit, replace) the cloud copy of a message this phone sent. Retries quietly. */
export async function putCloudCopy(conversationId: string, messageId: string, content: ChatContent): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await rpc("chat_history_put", { p_message: messageId, p_sealed: await seal(conversationId, content) });
      return true;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
    }
  }
  return false;
}

/** Readable copies of these messages from the cloud (members only; deleted or hidden ones never come back). */
export async function fetchCloudCopies(conversationId: string, messageIds: string[]): Promise<Map<string, { content: ChatContent; updatedAt: string }>> {
  const out = new Map<string, { content: ChatContent; updatedAt: string }>();
  for (let i = 0; i < messageIds.length; i += 200) {
    const rows = (await rpc<{ message_id: string; sealed: string; updated_at: string }[]>("chat_history_get", { p_conversation: conversationId, p_ids: messageIds.slice(i, i + 200) })) ?? [];
    for (const row of rows) {
      const content = await open(conversationId, row.sealed);
      if (content) out.set(row.message_id, { content, updatedAt: row.updated_at });
    }
  }
  return out;
}

/**
 * Messages this phone sent before cloud copies existed: upload the ones the
 * server doesn't have yet, so the member's other and future phones see them.
 */
export async function backfillCloudCopies(conversationId: string, own: { id: string; content: ChatContent }[]): Promise<void> {
  if (!own.length || backfilled.has(conversationId)) return;
  backfilled.add(conversationId);
  try {
    const missing = new Set((await rpc<string[]>("chat_history_missing", { p_conversation: conversationId, p_ids: own.slice(0, 200).map((m) => m.id) })) ?? []);
    for (const message of own) {
      if (missing.has(message.id)) await putCloudCopy(conversationId, message.id, message.content);
    }
  } catch {
    backfilled.delete(conversationId); // Try again next time the chat opens.
  }
}

/** Sign-out or another account: forget the keys held in memory. */
export function clearCloudKeys(): void {
  keys.clear();
  backfilled.clear();
}
