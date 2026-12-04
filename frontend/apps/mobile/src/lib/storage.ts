/**
 * Small on-device JSON documents (saved stories, reading history, reader and
 * radio preferences). They live in the app's private document directory —
 * never synced, never sent anywhere — and survive app updates. SecureStore
 * stays reserved for the session and push choices, which are tiny.
 */
import { File, Paths } from "expo-file-system";

function fileFor(name: string): File {
  return new File(Paths.document, `epelawa-${name}.json`);
}

export async function readJson<T>(name: string, fallback: T): Promise<T> {
  try {
    const file = fileFor(name);
    if (!file.exists) return fallback;
    const parsed: unknown = JSON.parse(await file.text());
    return parsed === null || parsed === undefined ? fallback : (parsed as T);
  } catch {
    return fallback;
  }
}

export async function writeJson(name: string, value: unknown): Promise<void> {
  try {
    const file = fileFor(name);
    if (!file.exists) file.create({ intermediates: true });
    await file.write(JSON.stringify(value));
  } catch {
    // Preferences are a convenience; the app keeps working from memory.
  }
}

export function removeJson(name: string): void {
  try {
    const file = fileFor(name);
    if (file.exists) file.delete();
  } catch {
    // Nothing to clean up.
  }
}

/** Bytes used by one stored document (0 when missing or unreadable). */
export function fileSize(name: string): number {
  try {
    const file = fileFor(name);
    return file.exists ? file.size ?? 0 : 0;
  } catch {
    return 0;
  }
}
