import { File, Paths } from "expo-file-system";
import type { QueueDocument } from "./offline-queue-core";

const FILE = "admin-offline-queue.v3";
const LEGACY_FILE = "admin-offline-queue.v2";
const MAX_FILE_BYTES = 8 * 1024 * 1024;
function documentFile(name: string) { return new File(Paths.document, `epelawa-${name}.json`); }
async function read(name: string): Promise<unknown> {
  const file = documentFile(name);
  if (!file.exists) return null;
  if ((file.size ?? MAX_FILE_BYTES + 1) > MAX_FILE_BYTES) throw new Error("Offline queue is too large to read safely.");
  // Unlike convenience preference reads, malformed/unreadable queue data must
  // not silently become an empty queue and overwrite saved work.
  const value: unknown = JSON.parse(await file.text());
  if (value === null) throw new Error("Offline queue contains invalid null data.");
  return value;
}
export async function readAdminQueue(): Promise<unknown> {
  const current = await read(FILE);
  if (current !== null) return current;
  const legacy = await read(LEGACY_FILE);
  if (legacy === null) return null;
  if (!Array.isArray(legacy)) throw new Error("Older offline changes could not be read.");
  // v2 has no dispatch marker: any entry may already have reached the server.
  // Preserve valid owned entries for review, but never migrate them as sendable.
  return { version: 3, items: legacy.map((entry: unknown) => entry && typeof entry === "object" ? { ...entry, state: "uncertain" } : entry) };
}
export async function writeAdminQueue(document: QueueDocument): Promise<void> {
  const serialized = JSON.stringify(document);
  if (serialized.length * 3 > MAX_FILE_BYTES) throw new Error("Offline queue exceeds the storage budget.");
  const temporary = documentFile(`${FILE}.pending`);
  // The queue serializes every call. Await all current Expo async file methods;
  // never use the preference helper that intentionally swallows storage errors.
  await temporary.create({ intermediates: true, overwrite: true });
  await temporary.write(serialized);
  await temporary.move(documentFile(FILE), { overwrite: true });
  // Keep the old file until replacement succeeds; v3 always takes precedence.
  // No automatic deletion of an unowned v1 file or uncertain server-side work.
}
