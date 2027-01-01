/** Scoped recovery only. Never reloads the JS runtime, clears mutation tracking,
 * sweeps cache-folder files, signs out or touches private/saved state. A read
 * refresh cannot promise to repair a provider outage or arbitrary application bug. */
import { Image } from "expo-image";
import { queryClient } from "./query-client";
import { readJson, writeJson } from "./storage";
import { dropOfflineSnapshot } from "./offline-cache";
import { isPersistableKey } from "./snapshot-core";
import { useOfflineQueue } from "../features/admin/offline-queue";
import { mayReload, withReload, type RecoveryLog } from "./recovery-core";

const LOG = "recovery.v1";
let inFlight: Promise<RecoveryResult> | null = null;
let sessionLog: RecoveryLog | null = null;
export type RecoveryResult = "recovered" | "busy" | "incomplete" | "gave-up";
function pendingWrite(): boolean {
  return queryClient.getMutationCache().getAll().some((mutation) => mutation.state.status === "pending") || useOfflineQueue.getState().flushing;
}
async function recover(): Promise<RecoveryResult> {
  if (pendingWrite()) return "busy";
  const now = Date.now();
  const diskLog = await readJson<RecoveryLog | null>(LOG, null);
  if (!mayReload(sessionLog, now) || !mayReload(diskLog, now)) return "gave-up";
  sessionLog = withReload(sessionLog, now);
  await writeJson(LOG, withReload(diskLog, now));
  if (pendingWrite()) return "busy";
  try {
    // Snapshot clearing waits behind any dispatched save; no late resurrection.
    await dropOfflineSnapshot(queryClient);
    const publicRead = (query: { queryKey: readonly unknown[] }) => isPersistableKey(query.queryKey);
    await queryClient.cancelQueries({ predicate: publicRead });
    queryClient.removeQueries({ predicate: publicRead });
    const images = await Promise.all([Image.clearMemoryCache(), Image.clearDiskCache()]);
    return images.every(Boolean) ? "recovered" : "incomplete";
  } catch { return "incomplete"; }
}

/** Deduplicated, rate-limited public-read reset. The caller retries its boundary
 * in place; no native reload can discard unrelated unsaved component state. */
export function recoverPublicReads(): Promise<RecoveryResult> {
  if (!inFlight) inFlight = recover().catch((): RecoveryResult => "incomplete").finally(() => { inFlight = null; });
  return inFlight;
}
export const RECOVERY_COPY = {
  busy: "A change is still being sent. Recovery did not reset it. Wait for its result and check the affected record before trying again.",
  incomplete: "Some temporary data could not be refreshed. Your saved work was not reset. You can try this screen again.",
};
