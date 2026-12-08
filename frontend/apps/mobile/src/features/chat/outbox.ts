/**
 * Messages that haven't gone out yet survive leaving the chat (and closing the
 * app). Each message is written here before it is sent and removed once the
 * server has it. Leaving a chat with messages still waiting sends them in the
 * background; opening the chat again shows whatever is still waiting as
 * "sending" (or "not sent, tap to retry") and carries on.
 */
import { Directory, File, Paths } from "expo-file-system";
import { readJson, writeJson } from "../../lib/storage";
import { withDeadline } from "../../lib/with-timeout";
import { clientUuid, fetchInfo, type ChatContent } from "./api";
import { ensureDevice } from "./crypto/e2ee";
import { sendContent } from "./engine";
import { uploadChatFile, type UploadInput } from "./media";
import { supabase } from "../../lib/supabase";

export type OutboxItem = {
  localId: string;
  content: ChatContent;
  upload?: UploadInput;
  mentions: string[];
  replyTo: string | null;
  at: number;
  /** Why the last try failed (shown under the message); null while it's waiting. */
  failed?: string | null;
};

const FILE = "chat-outbox.v1";
/** Messages older than this are dropped rather than sent days late. */
export const OUTBOX_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;

let state: Record<string, OutboxItem[]> | null = null;
let loading: Promise<Record<string, OutboxItem[]>> | null = null;
/** Messages being sent right now (by the chat screen or in the background). */
const sending = new Set<string>();
/** Chats open on screen: the screen sends their messages itself. */
const claimed = new Set<string>();
const flushing = new Map<string, Promise<void>>();

async function all(): Promise<Record<string, OutboxItem[]>> {
  if (state) return state;
  loading ??= readJson<Record<string, OutboxItem[]>>(FILE, {}).then((stored) => {
    const now = Date.now();
    const clean: Record<string, OutboxItem[]> = {};
    for (const [chat, items] of Object.entries(stored && typeof stored === "object" ? stored : {})) {
      const fresh = Array.isArray(items) ? items.filter((item) => item && typeof item.localId === "string" && now - (item.at ?? 0) < OUTBOX_MAX_AGE_MS) : [];
      if (fresh.length) clean[chat] = fresh;
    }
    state = clean;
    return clean;
  });
  return loading;
}

function save(): void {
  if (state) void writeJson(FILE, state);
}

function keptFolder(): Directory {
  const d = new Directory(Paths.document, "chat-outbox");
  if (!d.exists) d.create({ intermediates: true });
  return d;
}

export async function readOutbox(chatId: string): Promise<OutboxItem[]> {
  return [...((await all())[chatId] ?? [])];
}

export async function putOutbox(chatId: string, item: OutboxItem): Promise<void> {
  const store = await all();
  store[chatId] = [...(store[chatId] ?? []).filter((x) => x.localId !== item.localId), item];
  save();
}

export async function markOutbox(chatId: string, localId: string, failed: string | null): Promise<void> {
  const store = await all();
  const items = store[chatId];
  if (!items) return;
  store[chatId] = items.map((x) => (x.localId === localId ? { ...x, failed } : x));
  save();
}

export async function dropOutbox(chatId: string, localId: string): Promise<void> {
  const store = await all();
  const items = store[chatId] ?? [];
  const gone = items.find((x) => x.localId === localId);
  if (gone?.upload?.uri.includes("/chat-outbox/")) {
    try {
      const f = new File(gone.upload.uri);
      if (f.exists) f.delete();
    } catch {
      // Best effort.
    }
  }
  const rest = items.filter((x) => x.localId !== localId);
  if (rest.length) store[chatId] = rest;
  else delete store[chatId];
  save();
}

/** Files picked for a waiting message live in a temporary folder; keep a copy that lasts. */
async function keepUploads(chatId: string): Promise<void> {
  const store = await all();
  let changed = false;
  for (const item of store[chatId] ?? []) {
    if (!item.upload || item.upload.uri.includes("/chat-outbox/") || item.upload.uri.includes("/stickers/")) continue;
    try {
      const source = new File(item.upload.uri);
      if (!source.exists) continue;
      const ext = item.upload.uri.match(/\.([a-z0-9]{2,5})$/i)?.[1] ?? "bin";
      const target = new File(keptFolder(), `${item.localId}.${ext}`);
      if (target.exists) target.delete();
      source.copySync(target);
      item.upload = { ...item.upload, uri: target.uri };
      changed = true;
    } catch {
      // Sent from the original file if it is still there.
    }
  }
  if (changed) save();
}

export function claimChat(chatId: string): void {
  claimed.add(chatId);
}

/** The chat screen closed: anything still waiting goes out in the background. */
export function releaseChat(chatId: string, userId: string | null): void {
  claimed.delete(chatId);
  if (!userId) return;
  void keepUploads(chatId).then(() => flushOutbox(chatId, userId));
}

/** Resolves once a background send for this chat (if any) has finished. */
export function outboxIdle(chatId: string): Promise<void> {
  return flushing.get(chatId) ?? Promise.resolve();
}

export function isSending(localId: string): boolean {
  return sending.has(localId);
}

// Upload progress of waiting attachments (0–1), for the bar on the bubble.
const progress = new Map<string, number>();
const progressListeners = new Set<() => void>();
const cancelled = new Set<string>();

function setProgress(localId: string, fraction: number | null): void {
  if (fraction === null) progress.delete(localId);
  else progress.set(localId, Math.max(0, Math.min(1, fraction)));
  for (const listener of progressListeners) listener();
}

export function uploadProgress(localId: string): number | null {
  return progress.get(localId) ?? null;
}

export function subscribeUploadProgress(listener: () => void): () => void {
  progressListeners.add(listener);
  return () => progressListeners.delete(listener);
}

/**
 * Cancel a waiting message (an upload in progress included). It leaves the outbox
 * at once; an upload already running finishes in the background and is then
 * thrown away instead of being sent.
 */
export async function cancelQueued(chatId: string, localId: string): Promise<void> {
  cancelled.add(localId);
  setProgress(localId, null);
  await dropOutbox(chatId, localId);
}

/**
 * Sends one waiting message. The chat screen and the background sender both use
 * this, so a message is never sent twice.
 */
export async function sendQueued(chatId: string, userId: string, item: OutboxItem, info: Parameters<typeof sendContent>[1]): Promise<{ id: string; created_at: string } | null> {
  if (sending.has(item.localId) || cancelled.has(item.localId)) return null;
  sending.add(item.localId);
  try {
    const content = { ...item.content };
    if (item.upload && !content.media) {
      setProgress(item.localId, 0);
      content.media = await uploadChatFile(info.id, item.upload, info.e2ee, (fraction) => { if (!cancelled.has(item.localId)) setProgress(item.localId, fraction); });
      // Cancelled while it was uploading: remove the file again and send nothing.
      if (cancelled.has(item.localId)) {
        const object = content.media.key.replace(/^chat\//, "");
        void supabase().storage.from("chat-media").remove([object]).then(() => undefined, () => undefined);
        return null;
      }
    }
    if (cancelled.has(item.localId)) return null;
    const result = await sendContent(userId, info, content, { replyTo: item.replyTo, mentions: item.mentions, clientId: clientUuid(item.localId) });
    await dropOutbox(chatId, item.localId);
    return result;
  } finally {
    sending.delete(item.localId);
    setProgress(item.localId, null);
  }
}

export function flushOutbox(chatId: string, userId: string): Promise<void> {
  if (claimed.has(chatId)) return Promise.resolve();
  const running = flushing.get(chatId);
  if (running) return running;
  const job = (async () => {
    const items = (await readOutbox(chatId)).filter((item) => !item.failed && !sending.has(item.localId));
    if (!items.length) return;
    const info = await withDeadline(fetchInfo(chatId), 15_000, "outbox_info").catch(() => null);
    if (!info?.member) return;
    if (info.e2ee) {
      const device = await withDeadline(ensureDevice(userId), 30_000, "outbox_device").catch(() => null);
      if (!device?.approved) return;
    }
    for (const item of items) {
      if (claimed.has(chatId)) return; // The chat was opened again; it takes over.
      try {
        await sendQueued(chatId, userId, item, info);
      } catch {
        return; // Still offline (or not allowed): the chat shows it next time.
      }
    }
  })().finally(() => flushing.delete(chatId));
  flushing.set(chatId, job);
  return job;
}

/** Sign-out: nothing waiting is sent from another account. */
export function clearOutbox(): void {
  state = {};
  loading = null;
  save();
  try {
    const d = new Directory(Paths.document, "chat-outbox");
    if (d.exists) d.delete();
  } catch {
    // Best effort.
  }
}
