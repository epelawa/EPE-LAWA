/** Private, expendable PUBLIC read snapshot only. No preference, queue, saved
 * story, document, session or key paths are accepted by this storage boundary. */
import { File, Paths } from "expo-file-system";
import { OFFLINE_SNAPSHOT_MAX_BYTES, utf8Bytes } from "./offline-snapshot";

const SNAPSHOT = "offline-cache-v3";
const OLD_SNAPSHOTS = ["offline-cache-v1", "offline-cache-v2"];
const TEMPORARY = `${SNAPSHOT}.pending`;
function file(name: string) { return new File(Paths.document, `epelawa-${name}.json`); }
async function remove(names: readonly string[]): Promise<void> {
  let failed = false;
  for (const name of names) {
    try { const entry = file(name); if (entry.exists) await entry.delete(); }
    catch { failed = true; }
  }
  if (failed) throw new Error("Snapshot cleanup incomplete");
}
export async function removeLegacySnapshots(): Promise<void> { await remove(OLD_SNAPSHOTS); }
export async function removeOfflineSnapshots(): Promise<void> { await remove([SNAPSHOT, TEMPORARY, ...OLD_SNAPSHOTS]); }
export async function readOfflineSnapshot(): Promise<unknown> {
  const entry = file(SNAPSHOT);
  if (!entry.exists) return null;
  if (entry.size === null || entry.size > OFFLINE_SNAPSHOT_MAX_BYTES) throw new Error("Snapshot file exceeds budget");
  return JSON.parse(await entry.text()) as unknown;
}
export async function writeOfflineSnapshot(serialized: string): Promise<void> {
  if (utf8Bytes(serialized) > OFFLINE_SNAPSHOT_MAX_BYTES) throw new Error("Snapshot exceeds budget");
  const temporary = file(TEMPORARY);
  await temporary.create({ intermediates: true, overwrite: true });
  await temporary.write(serialized);
  await temporary.move(file(SNAPSHOT), { overwrite: true });
}
export function offlineSnapshotBytes(): number {
  try { const entry = file(SNAPSHOT); return entry.exists ? entry.size ?? 0 : 0; }
  catch { return 0; }
}
