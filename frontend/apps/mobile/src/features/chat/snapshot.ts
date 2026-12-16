/**
 * The recent history of each chat, so opening a chat you've seen before shows its
 * messages at once while the newest ones load in the background. The skeleton is
 * only for a chat this phone has never opened.
 *
 * Kept in memory for this session and, between launches, as a sealed document in
 * the same on-device vault as the encrypted-chat keys (AES-256-GCM, key in the
 * Keychain / Keystore). Signing out wipes the vault, and with it every snapshot.
 *
 * The copy is deep on purpose (WhatsApp-style): with data off for weeks, a chat
 * still opens with months of messages to scroll through, because every page the
 * phone saw online is merged in and the newest 300 are kept sealed on disk.
 */
import type { ChatInfo } from "./api";
import type { UiMessage } from "./engine";
import { readSealed, removeSealed, writeSealed } from "./crypto/vault";
import { withTimeout } from "../../lib/with-timeout";

export type ChatSnapshot = { info: ChatInfo | null; messages: UiMessage[]; at: number };

/** How many of the newest messages per chat stay on the phone for offline reading. */
export const SNAPSHOT_SIZE = 300;
/** Reading it must never hold the screen up: past this, open as if there were none. */
const READ_BUDGET_MS = 1_200;
const SAVE_DELAY_MS = 800;

const memory = new Map<string, ChatSnapshot>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const docName = (conversationId: string) => `snap-${conversationId}`;

/** Only finished, server-confirmed messages are kept (no sending/failed bubbles). */
export function snapshotOf(info: ChatInfo | null, messages: UiMessage[], at = Date.now()): ChatSnapshot {
  return { info, messages: messages.filter((m) => !m.localId && m.state !== "pending" && m.state !== "failed").slice(0, SNAPSHOT_SIZE), at };
}

/** Instant, in-memory only (for the first render). */
export function peekSnapshot(conversationId: string): ChatSnapshot | null {
  return memory.get(conversationId) ?? null;
}

/** In memory, else the sealed copy from an earlier launch; null when there's none or it's slow. */
export async function readSnapshot(conversationId: string): Promise<ChatSnapshot | null> {
  const hot = memory.get(conversationId);
  if (hot) return hot;
  const saved = await withTimeout(readSealed<ChatSnapshot | null>(docName(conversationId), null), READ_BUDGET_MS, null);
  if (!saved || !Array.isArray(saved.messages)) return null;
  // A newer copy may have been saved while this one was being read.
  const latest = memory.get(conversationId);
  if (latest) return latest;
  remember(conversationId, saved);
  return saved;
}

/** How many chats from the top of the inbox are read into memory ahead of a tap. */
export const WARM_CHATS = 20;
/** At most this many snapshots are kept in memory (each is ≤ SNAPSHOT_SIZE messages). */
export const MEMORY_CHATS = 60;
let warming: Promise<void> | null = null;

/**
 * Reads the saved copies of the top chats into memory ahead of time (launch, inbox
 * shown), one after another so the phone stays smooth. A chat tapped afterwards
 * opens with its messages on the very first frame instead of a blank moment.
 */
export function warmSnapshots(conversationIds: readonly string[], limit = WARM_CHATS): Promise<void> {
  if (warming) return warming;
  const todo = conversationIds.slice(0, limit).filter((id) => !memory.has(id));
  if (!todo.length) return Promise.resolve();
  warming = (async () => {
    for (const id of todo) await readSnapshot(id).catch(() => null);
  })().finally(() => { warming = null; });
  return warming;
}

/** Keeps memory bounded: the least recently used chats leave memory (their sealed copy stays). */
function remember(conversationId: string, snapshot: ChatSnapshot): void {
  memory.delete(conversationId);
  memory.set(conversationId, snapshot);
  while (memory.size > MEMORY_CHATS) {
    const oldest = memory.keys().next().value;
    if (oldest === undefined || timers.has(oldest)) break;
    memory.delete(oldest);
  }
}

export function saveSnapshot(conversationId: string, info: ChatInfo | null, messages: UiMessage[]): void {
  const snapshot = snapshotOf(info, messages);
  if (!snapshot.messages.length && !info) return;
  remember(conversationId, snapshot);
  const previous = timers.get(conversationId);
  if (previous) clearTimeout(previous);
  timers.set(conversationId, setTimeout(() => {
    timers.delete(conversationId);
    const latest = memory.get(conversationId);
    if (latest) void writeSealed(docName(conversationId), latest).catch(() => undefined);
  }, SAVE_DELAY_MS));
}

export function dropSnapshot(conversationId: string): void {
  memory.delete(conversationId);
  const timer = timers.get(conversationId);
  if (timer) clearTimeout(timer);
  timers.delete(conversationId);
  removeSealed(docName(conversationId));
}

/** Low memory: keep only the chat on screen (and any unsaved copy); the rest reload from disk. */
export function trimSnapshots(keep: string | null): void {
  for (const id of [...memory.keys()]) {
    if (id !== keep && !timers.has(id)) memory.delete(id);
  }
}

/** Sign-out: the sealed files go with the vault; this clears what's in memory. */
export function clearSnapshots(): void {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
  memory.clear();
}

/**
 * Offline search: the last screenful of each chat kept on this phone (used when
 * the server can't be reached, so plain chats are still searchable offline).
 */
export async function searchSnapshots(conversationIds: string[], query: string): Promise<{ conversationId: string; message: UiMessage }[]> {
  const needle = query.trim().toLowerCase();
  if (needle.length < 2) return [];
  const hits: { conversationId: string; message: UiMessage }[] = [];
  for (const id of conversationIds) {
    const snapshot = await readSnapshot(id).catch(() => null);
    for (const message of snapshot?.messages ?? []) {
      const c = message.content;
      const text = [c?.body, c?.media?.name, c?.poll?.question, c?.share?.title, c?.location?.label].filter(Boolean).join(" ").toLowerCase();
      if (text.includes(needle)) hits.push({ conversationId: id, message });
      if (hits.length >= 100) return hits;
    }
  }
  return hits;
}
