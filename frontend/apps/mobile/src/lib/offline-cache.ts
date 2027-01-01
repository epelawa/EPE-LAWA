/** Public read snapshots only: bounded, single-writer, revocable during clear or
 * launch cancellation. No network calls, mutations or private account state. */
import { AppState } from "react-native";
import { dehydrate, hashKey, hydrate, type DehydratedState, type Query, type QueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { APP_BUILD_ID } from "./config";
import { boundedOfflineSnapshot, OFFLINE_SNAPSHOT_MAX_BYTES } from "./offline-snapshot";
import { PERSISTED_ROOTS, isPersistableKey, isPlainJson, sanitizeSnapshotQueries } from "./snapshot-core";
import { offlineSnapshotBytes, readOfflineSnapshot, removeLegacySnapshots, removeOfflineSnapshots, writeOfflineSnapshot } from "./offline-snapshot-store";

const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_BYTES = OFFLINE_SNAPSHOT_MAX_BYTES;
const WRITE_EVERY_MS = 5_000;
export { PERSISTED_ROOTS };

// One physical file, including across multiple subscribers/clients. Invalidating
// the generation is synchronous; clear then waits behind any dispatched write.
let generation = 0;
let operations: Promise<void> = Promise.resolve();
function serial<T>(work: () => Promise<T>): Promise<T> {
  const result = operations.then(work);
  operations = result.then(() => {}, () => {});
  return result;
}
type ClientState = { blocked: Set<string>; stop?: () => void };
const states = new WeakMap<QueryClient, ClientState>();
function stateFor(client: QueryClient): ClientState {
  let state = states.get(client);
  if (!state) {
    state = { blocked: new Set() };
    states.set(client, state);
    const owned = state;
    // A manual setQueryData/optimistic update is NOT evidence of a fresh read.
    client.getQueryCache().subscribe((event) => {
      if (event.type === "updated" && event.action.type === "success" && !event.action.manual) owned.blocked.delete(event.query.queryHash);
    });
  }
  return state;
}
export function shouldPersistQuery(query: Query): boolean {
  return isPersistableKey(query.queryKey) && query.state.status === "success" && query.state.data !== undefined;
}
function shouldWriteQuery(client: QueryClient, query: Query): boolean {
  return shouldPersistQuery(query) && !stateFor(client).blocked.has(query.queryHash) && isPlainJson(query.state.data);
}

/** Project only public data/key/time; never persist metadata, promises, errors,
 * fetch payloads or a disk-controlled query hash into another cache identity. */
function restorableQueries(raw: unknown, now: number): DehydratedState["queries"] {
  return sanitizeSnapshotQueries<DehydratedState["queries"][number]>(raw).flatMap((query) => {
    const at = query.state.dataUpdatedAt;
    if (!Number.isFinite(at) || at <= 0 || at > now + 60_000 || now - at > MAX_AGE_MS) return [];
    return [{
      queryKey: query.queryKey, queryHash: hashKey(query.queryKey), dehydratedAt: at,
      state: {
        data: query.state.data, dataUpdatedAt: at, dataUpdateCount: 1,
        error: null, errorUpdatedAt: 0, errorUpdateCount: 0,
        fetchFailureCount: 0, fetchFailureReason: null, fetchMeta: null,
        isInvalidated: true, status: "success" as const, fetchStatus: "idle" as const,
      },
    }];
  }).slice(0, 200);
}

/** A cancelled or superseded launch never hydrates late over the live screen. */
export async function restoreOfflineCache(client: QueryClient, signal?: AbortSignal): Promise<boolean> {
  const token = generation;
  stateFor(client);
  if (signal?.aborted || token !== generation) return false;
  try {
    await serial(removeLegacySnapshots);
    if (signal?.aborted || token !== generation) return false;
    // Read-only native work need not hold the writer barrier. A slow/abandoned
    // startup read must not block explicit clear or future saves indefinitely.
    const value = await readOfflineSnapshot();
    if (signal?.aborted || token !== generation) return false;
    if (!value || typeof value !== "object") return false;
    const snapshot = value as { savedAt?: unknown; version?: unknown; state?: DehydratedState };
    if (typeof snapshot.savedAt !== "number" || !Number.isFinite(snapshot.savedAt) || snapshot.savedAt <= 0 || snapshot.savedAt > Date.now() + 60_000 || Date.now() - snapshot.savedAt > MAX_AGE_MS || snapshot.version !== APP_BUILD_ID) return false;
    const queries = restorableQueries(snapshot.state?.queries, Date.now()).filter((query) => !stateFor(client).blocked.has(query.queryHash));
    if (!queries.length) return false;
    hydrate(client, { mutations: [], queries });
    return true;
  } catch { return false; }
}

/** Keeps one coalesced save queued per subscriber, never an unbounded background
 * event backlog. Stopping prevents timers/queued saves (not a dispatched OS write). */
export function persistOfflineCache(client: QueryClient): () => void {
  const clientState = stateFor(client);
  clientState.stop?.();
  let active = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running = false;
  let dirty = false;
  const save = async () => {
    if (!active) return;
    if (running) { dirty = true; return; }
    running = true;
    const token = generation;
    try {
      const state = dehydrate(client, { shouldDehydrateQuery: (query) => shouldWriteQuery(client, query), shouldDehydrateMutation: () => false });
      const queries = restorableQueries(state.queries, Date.now());
      const snapshot = boundedOfflineSnapshot(queries, { savedAt: Date.now(), version: APP_BUILD_ID }, MAX_BYTES);
      const serialized = snapshot ? JSON.stringify(snapshot) : null;
      await serial(async () => {
        if (!active || token !== generation) return;
        if (serialized === null) await removeOfflineSnapshots();
        else await writeOfflineSnapshot(serialized);
      });
    } catch { /* Expendable cache failure: no claimed successful save, no retry loop. */ }
    finally {
      running = false;
      if (dirty && active) { dirty = false; schedule(); }
    }
  };
  const schedule = () => {
    if (!active || timer) return;
    timer = setTimeout(() => { timer = null; void save(); }, WRITE_EVERY_MS);
  };
  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (event.type === "updated" && event.action.type === "success" && shouldPersistQuery(event.query)) schedule();
  });
  const appState = AppState.addEventListener("change", (status) => { if (status === "background") void save(); });
  const stop = () => {
    active = false;
    unsubscribe();
    appState.remove();
    if (timer) clearTimeout(timer);
    if (clientState.stop === stop) clientState.stop = undefined;
  };
  clientState.stop = stop;
  return stop;
}

/** Clear is a barrier, not a fire-and-forget delete. Cached reads stay on screen
 * but cannot be written again until a successful non-manual fetch refreshes them. */
export async function dropOfflineSnapshot(client: QueryClient): Promise<void> {
  generation++;
  const state = stateFor(client);
  for (const query of client.getQueryCache().getAll()) state.blocked.add(query.queryHash);
  await serial(removeOfflineSnapshots);
}
export function offlineCacheBytes(): number { return offlineSnapshotBytes(); }

/** Returns false on partial cleanup. Never clears a mutation cache or reloads. */
export async function clearOfflineData(client: QueryClient): Promise<boolean> {
  let complete = true;
  try { await dropOfflineSnapshot(client); } catch { complete = false; }
  try { if (!await Image.clearDiskCache()) complete = false; } catch { complete = false; }
  // Mark reviewed public reads stale, without starting network activity just to
  // undo the clear. The ordinary focus/reconnect/read lifecycle refreshes later.
  try { await client.invalidateQueries({ predicate: (query) => isPersistableKey(query.queryKey), refetchType: "none" }); }
  catch { complete = false; }
  return complete;
}
