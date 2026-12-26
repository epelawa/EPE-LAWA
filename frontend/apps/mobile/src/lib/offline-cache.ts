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
import { boundedOfflineSnapshot, OFFLINE_SNAPSHOT_MAX_BYTES } from "./offline-snapshot";
import { PERSISTED_ROOTS, isPersistableKey, isPlainJson, sanitizeSnapshotQueries } from "./snapshot-core";

// v2: v1 snapshots could hold a Set (Square unread markers) that came back as `{}`
// and crashed the Village Square tab on the next launch. They are deleted unread.
const SNAPSHOT = "offline-cache-v2";
const OLD_SNAPSHOTS = ["offline-cache-v1"];
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_BYTES = OFFLINE_SNAPSHOT_MAX_BYTES;
const WRITE_EVERY_MS = 5_000;

export { PERSISTED_ROOTS };

/** `version`: the app version that wrote it — a snapshot from another version is dropped (data shapes change between updates). */
type Snapshot = { savedAt: number; version?: string; state: DehydratedState };

export function shouldPersistQuery(query: Query): boolean {
  return isPersistableKey(query.queryKey) && query.state.status === "success" && query.state.data !== undefined;
}

/** Written to disk only when the data survives JSON exactly (checked at save time, not on every update). */
function shouldWriteQuery(query: Query): boolean {
  return shouldPersistQuery(query) && isPlainJson(query.state.data);
}

/** Restores the last snapshot into the query cache (data shows instantly, then refreshes when online). */
export async function restoreOfflineCache(client: QueryClient): Promise<boolean> {
  for (const old of OLD_SNAPSHOTS) removeJson(old);
  // Reject older over-budget files before allocating/parsing their contents.
  if (fileSize(SNAPSHOT) > MAX_BYTES) {
    removeJson(SNAPSHOT);
    return false;
  }
  const snapshot = await readJson<Snapshot | null>(SNAPSHOT, null);
  if (!snapshot || typeof snapshot.savedAt !== "number" || !snapshot.state || Date.now() - snapshot.savedAt > MAX_AGE_MS) return false;
  if (snapshot.version !== APP_BUILD_ID) {
    removeJson(SNAPSHOT);
    return false;
  }
  try {
    // Same rules as when writing: anything personal, unknown or not plain JSON is skipped.
    const queries = sanitizeSnapshotQueries<DehydratedState["queries"][number]>(snapshot.state.queries);
    if (queries.length === 0) return false;
    hydrate(client, { mutations: [], queries });
    return true;
  } catch {
    removeJson(SNAPSHOT);
    return false;
  }
}

async function save(client: QueryClient): Promise<void> {
  const state = dehydrate(client, { shouldDehydrateQuery: shouldWriteQuery, shouldDehydrateMutation: () => false });
  const snapshot = boundedOfflineSnapshot(state.queries, { savedAt: Date.now(), version: APP_BUILD_ID }, MAX_BYTES);
  if (!snapshot) {
    // Do not leave an older snapshot behind when no current read can fit.
    removeJson(SNAPSHOT);
    return;
  }
  await writeJson(SNAPSHOT, snapshot);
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
  for (const old of OLD_SNAPSHOTS) removeJson(old);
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
