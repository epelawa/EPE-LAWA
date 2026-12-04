/**
 * "Retry" on a screen that broke (often after an app update meets data cached
 * by the previous version): clears the app's caches and reloads the app.
 *
 * Cleared: the offline snapshot, the in-memory query cache, the picture cache
 * and temporary files in the cache folder.
 * Kept: the sign-in session (SecureStore), downloaded past shows
 * (documents/recordings), saved stories, reading history and settings.
 * Never loops: a third Retry within 3 minutes does not reload (recovery-core.ts).
 */
import { Directory, File, Paths } from "expo-file-system";
import { Image } from "expo-image";
import { reloadAppAsync } from "expo";
import { queryClient } from "./query-client";
import { readJson, writeJson } from "./storage";
import { dropOfflineSnapshot } from "./offline-cache";
import { reportError } from "./crash-guard";
import { mayReload, withReload, type RecoveryLog } from "./recovery-core";

const LOG = "recovery.v1";

async function clearCaches(): Promise<void> {
  dropOfflineSnapshot();
  try {
    queryClient.clear();
  } catch {
    // nothing cached
  }
  await Image.clearMemoryCache().catch(() => false);
  await Image.clearDiskCache().catch(() => false);
  try {
    // Only the cache folder: downloads and preferences live in documents.
    for (const entry of new Directory(Paths.cache).list()) {
      if (entry instanceof File) entry.delete();
    }
  } catch {
    // the system may already have cleared it
  }
}

export type RecoveryResult = "reloading" | "gave-up";

/** Clears caches and reloads, unless that already happened twice in the last few minutes. */
export async function recoverAndReload(reason: string): Promise<RecoveryResult> {
  const now = Date.now();
  const log = await readJson<RecoveryLog | null>(LOG, null);
  await clearCaches();
  if (!mayReload(log, now)) return "gave-up";
  await writeJson(LOG, withReload(log, now));
  try {
    await reloadAppAsync(`recovery: ${reason}`.slice(0, 80));
    return "reloading";
  } catch (error) {
    reportError(error, "recovery");
    return "gave-up";
  }
}
