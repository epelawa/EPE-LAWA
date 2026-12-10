/**
 * The personal part of the offline cache: your chat list, unread counts,
 * notifications inbox and profile. Unlike the public snapshot (offline-cache.ts,
 * news and businesses), this is sealed with AES-256-GCM in the same on-phone
 * vault as the chat keys (key in the Keychain / Keystore) and belongs to one
 * member: it is only restored for the same account. Signing out keeps it sealed
 * for that member (the same phone next time, T135); another account signing in
 * or deleting the account deletes the vault and with it this file.
 *
 * After it is restored the Village Square opens on your chats at once and the
 * last-seen chats are read into memory, so opening one shows its messages on the
 * first frame instead of a loading screen.
 */
import { AppState } from "react-native";
import { dehydrate, hydrate, type DehydratedState, type Query, type QueryClient } from "@tanstack/react-query";
import { readSealed, writeSealed } from "../features/chat/crypto/vault";
import { isPlainJson } from "./snapshot-core";
import { APP_BUILD_ID } from "./config";
import { withTimeout } from "./with-timeout";

const DOC = "private-cache";
const WRITE_EVERY_MS = 6_000;
const MAX_CHARS = 1_500_000;
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
/** Chats read into memory after launch (the top of the list). */
const WARM_CHATS = 8;

/** This member's chat list, unread counts and chat info, and their notifications inbox. */
export function isPrivateKey(queryKey: unknown, userId: string): boolean {
  if (!Array.isArray(queryKey) || !userId) return false;
  const key = queryKey as unknown[];
  if (key.length === 3 && key[0] === "chat" && (key[1] === "inbox" || key[1] === "unread")) return key[2] === userId;
  // Chat info (title, members count, your role) for chats you opened: shown offline too.
  // The whole file belongs to one member and is wiped for anyone else, so the chat id is enough.
  if (key.length === 3 && key[0] === "chat" && key[1] === "info") return typeof key[2] === "string" && /^[0-9a-f-]{36}$/i.test(key[2]);
  if (key.length === 2 && (key[0] === "notifications" || key[0] === "notifications-unread")) return key[1] === userId;
  return false;
}

type Saved<P> = { savedAt: number; version: string; userId: string; profile: P | null; state: DehydratedState };

function shouldKeep(query: Query, userId: string): boolean {
  return isPrivateKey(query.queryKey, userId) && query.state.status === "success" && query.state.data !== undefined && isPlainJson(query.state.data);
}

/** Restores this member's sealed cache into the query client. Returns the saved profile, if any. */
export async function restorePrivateCache<P>(client: QueryClient, userId: string): Promise<{ restored: boolean; profile: P | null }> {
  const saved = await withTimeout(readSealed<Saved<P> | null>(DOC, null).catch(() => null), 2_000, null);
  if (!saved || saved.userId !== userId || saved.version !== APP_BUILD_ID || Date.now() - saved.savedAt > MAX_AGE_MS || !saved.state) {
    return { restored: false, profile: null };
  }
  try {
    const queries = (Array.isArray(saved.state.queries) ? saved.state.queries : []).filter(
      (query) => isPrivateKey(query?.queryKey, userId) && query.state?.status === "success" && isPlainJson(query.state.data),
    );
    // Never overwrite something fresher that already loaded.
    const fresh = queries.filter((query) => !client.getQueryState(query.queryKey)?.dataUpdatedAt);
    if (fresh.length) hydrate(client, { mutations: [], queries: fresh });
    return { restored: fresh.length > 0, profile: saved.profile ?? null };
  } catch {
    return { restored: false, profile: null };
  }
}

async function save<P>(client: QueryClient, userId: string, profile: () => P | null): Promise<void> {
  const state = dehydrate(client, { shouldDehydrateQuery: (query) => shouldKeep(query, userId), shouldDehydrateMutation: () => false });
  const payload: Saved<P> = { savedAt: Date.now(), version: APP_BUILD_ID, userId, profile: profile(), state };
  if (JSON.stringify(payload).length > MAX_CHARS) return;
  await writeSealed(DOC, payload).catch(() => undefined);
}

/** Keeps the sealed copy up to date for this member. Returns a function that stops it. */
export function persistPrivateCache<P>(client: QueryClient, userId: string, profile: () => P | null): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  const schedule = () => {
    if (timer || stopped) return;
    timer = setTimeout(() => {
      timer = null;
      if (!stopped) void save(client, userId, profile);
    }, WRITE_EVERY_MS);
  };
  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (event.type === "updated" && event.action.type === "success" && isPrivateKey(event.query.queryKey, userId)) schedule();
  });
  const appState = AppState.addEventListener("change", (status) => {
    if (status === "background" && !stopped) void save(client, userId, profile);
  });
  return () => {
    stopped = true;
    unsubscribe();
    appState.remove();
    if (timer) clearTimeout(timer);
  };
}

/** The first few chats of the list, read into memory so they open instantly. */
export async function warmChats(client: QueryClient, userId: string): Promise<void> {
  const lists = client.getQueriesData<{ id: string }[]>({ queryKey: ["chat", "inbox", userId] });
  const ids = (lists[0]?.[1] ?? []).slice(0, WARM_CHATS).map((row) => row.id).filter(Boolean);
  if (!ids.length) return;
  const { readSnapshot } = await import("../features/chat/snapshot");
  for (const id of ids) await readSnapshot(id).catch(() => null);
}
