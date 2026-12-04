/**
 * Offline mode: the last news, home sections, directory, radio and opened
 * stories are kept in a private on-phone snapshot, so after a restart with no
 * signal the app opens with what the reader saw last (marked stale and
 * refreshed automatically as soon as the phone is back online).
 *
 * - Only successful, public read queries are kept (never auth, account or
 *   mutation state).
 * - Writes are throttled (at most every 5 s while data changes, plus when the
 *   app goes to the background) and capped in size.
 * - This file never talks to the network.
 */
import { AppState } from "react-native";
import { dehydrate, hydrate, type DehydratedState, type Query, type QueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { fileSize, readJson, removeJson, writeJson } from "./storage";
import { APP_BUILD_ID } from "./config";

const SNAPSHOT = "offline-cache-v1";
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_BYTES = 2_500_000;
const WRITE_EVERY_MS = 5_000;

export const PERSISTED_ROOTS = new Set(["home", "news", "article", "weather", "discover", "business", "person", "radio", "square", "thread", "legal"]);

/** `version`: the app version that wrote it — a snapshot from another version is dropped (data shapes change between updates). */
type Snapshot = { savedAt: number; version?: string; state: DehydratedState };

export function shouldPersistQuery(query: Query): boolean {
  const root = query.queryKey[0];
  return typeof root === "string" && PERSISTED_ROOTS.has(root) && query.state.status === "success" && query.state.data !== undefined;
}

/** Restores the last snapshot into the query cache (data shows instantly, then refreshes when online). */
export async function restoreOfflineCache(client: QueryClient): Promise<boolean> {
  const snapshot = await readJson<Snapshot | null>(SNAPSHOT, null);
  if (!snapshot || typeof snapshot.savedAt !== "number" || !snapshot.state || Date.now() - snapshot.savedAt > MAX_AGE_MS) return false;
  if (snapshot.version !== APP_BUILD_ID) {
    removeJson(SNAPSHOT);
    return false;
  }
  try {
    hydrate(client, snapshot.state);
    return true;
  } catch {
    return false;
  }
}

async function save(client: QueryClient): Promise<void> {
  const state = dehydrate(client, { shouldDehydrateQuery: shouldPersistQuery, shouldDehydrateMutation: () => false });
  // Newest first; drop the oldest queries until the snapshot fits.
  state.queries.sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt);
  let json = JSON.stringify({ savedAt: Date.now(), version: APP_BUILD_ID, state });
  while (json.length > MAX_BYTES && state.queries.length > 1) {
    state.queries.splice(Math.ceil(state.queries.length * 0.75));
    json = JSON.stringify({ savedAt: Date.now(), version: APP_BUILD_ID, state });
  }
  await writeJson(SNAPSHOT, JSON.parse(json));
}

/** Keeps the snapshot up to date. Returns a function that stops it. */
export function persistOfflineCache(client: QueryClient): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const schedule = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      void save(client);
    }, WRITE_EVERY_MS);
  };
  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (event.type === "updated" && event.action.type === "success" && shouldPersistQuery(event.query)) schedule();
  });
  const appState = AppState.addEventListener("change", (status) => {
    if (status === "background") void save(client);
  });
  return () => {
    unsubscribe();
    appState.remove();
    if (timer) clearTimeout(timer);
  };
}

/** Deletes the offline snapshot only (used by Retry after a broken screen). */
export function dropOfflineSnapshot(): void {
  removeJson(SNAPSHOT);
}

/** Size of the offline snapshot on this phone, in bytes (0 when there is none). */
export function offlineCacheBytes(): number {
  return fileSize(SNAPSHOT);
}

/**
 * Frees the offline snapshot and the picture cache. Saved stories, reading
 * history and settings are untouched; everything else downloads again.
 */
export async function clearOfflineData(client: QueryClient): Promise<void> {
  removeJson(SNAPSHOT);
  try {
    await Image.clearDiskCache();
  } catch {
    // the picture cache may already be empty
  }
  // Keep what's on screen, but stop it being written back until it refreshes.
  client.getQueryCache().findAll().forEach((query) => {
    if (shouldPersistQuery(query)) void client.invalidateQueries({ queryKey: query.queryKey });
  });
}
