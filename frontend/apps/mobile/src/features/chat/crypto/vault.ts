/**
 * Encrypted on-device documents for chat keys, sessions and decrypted messages.
 *
 * Each document is one file in the app's private documents folder, sealed with
 * AES-256-GCM (expo-crypto, native). The 256-bit key lives in SecureStore —
 * the iOS Keychain / Android Keystore — and never leaves the phone. Removing
 * the key (sign-out, "Delete account") makes every document unreadable.
 */
import * as SecureStore from "expo-secure-store";
import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync } from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";
import { withDeadline } from "../../../lib/with-timeout";
import { utf8Decode, utf8Encode } from "./bytes";

const KEY_NAME = "epelawa.e2ee.vault-key.v1";
/** A Keychain/Keystore call that never answers must not block every later read. */
const KEY_DEADLINE_MS = 8_000;
let keyPromise: Promise<AESEncryptionKey> | null = null;

function vaultKey(): Promise<AESEncryptionKey> {
  if (!keyPromise) {
    keyPromise = withDeadline((async () => {
      const stored = await SecureStore.getItemAsync(KEY_NAME);
      if (stored) return AESEncryptionKey.import(stored, "base64");
      const key = await AESEncryptionKey.generate();
      await SecureStore.setItemAsync(KEY_NAME, await key.encoded("base64"), { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
      return key;
    })(), KEY_DEADLINE_MS, "vault_key").catch((error: unknown) => {
      keyPromise = null;
      throw error;
    });
  }
  return keyPromise;
}

function folder(): Directory {
  const dir = new Directory(Paths.document, "e2ee");
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

function fileFor(name: string): File {
  return new File(folder(), `${name.replace(/[^a-z0-9._-]+/gi, "-")}.bin`);
}

export async function sealBytes(plain: Uint8Array): Promise<Uint8Array> {
  const sealed = await aesEncryptAsync(plain, await vaultKey());
  return sealed.combined("bytes");
}

export async function openBytes(sealed: Uint8Array): Promise<Uint8Array> {
  return aesDecryptAsync(AESSealedData.fromCombined(sealed), await vaultKey(), { output: "bytes" });
}

/**
 * A missing or unreadable (corrupt, wrong key) document gives `fallback`. A key that
 * can't be fetched right now throws instead: answering with the empty fallback then
 * would let the next save overwrite the real document with it.
 */
export async function readSealed<T>(name: string, fallback: T): Promise<T> {
  const file = fileFor(name);
  if (!file.exists) return fallback;
  const key = await vaultKey();
  try {
    const sealed = await file.bytes();
    const parsed: unknown = JSON.parse(utf8Decode(await aesDecryptAsync(AESSealedData.fromCombined(sealed), key, { output: "bytes" })));
    return (parsed ?? fallback) as T;
  } catch {
    return fallback;
  }
}

const writes = new Map<string, Promise<void>>();

/** Writes are queued per document so a slow write never lands after a newer one. */
export function writeSealed(name: string, value: unknown): Promise<void> {
  const previous = writes.get(name) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(async () => {
    const sealed = await sealBytes(utf8Encode(JSON.stringify(value)));
    const file = fileFor(name);
    if (!file.exists) file.create({ intermediates: true });
    await file.write(sealed);
  });
  writes.set(name, next);
  return next;
}

export function removeSealed(name: string): void {
  try {
    const file = fileFor(name);
    if (file.exists) file.delete();
  } catch {
    // Nothing to remove.
  }
}

/** Names of the sealed documents starting with `prefix` (e.g. every chat snapshot, for the backup). */
export function listSealed(prefix: string): string[] {
  try {
    const dir = new Directory(Paths.document, "e2ee");
    if (!dir.exists) return [];
    return dir.list()
      .filter((entry): entry is File => entry instanceof File)
      .map((file) => file.name.replace(/\.bin$/, ""))
      .filter((name) => name.startsWith(prefix));
  } catch {
    return [];
  }
}

/** Bytes used by the sealed documents (Settings → Storage & Data). */
export function sealedBytes(): number {
  try {
    const dir = new Directory(Paths.document, "e2ee");
    if (!dir.exists) return 0;
    return dir.list().reduce((sum, entry) => sum + (entry instanceof File ? entry.size ?? 0 : 0), 0);
  } catch {
    return 0;
  }
}

/** Sign-out / account deletion: forget the key and every sealed document. */
export async function wipeVault(): Promise<void> {
  keyPromise = null;
  await SecureStore.deleteItemAsync(KEY_NAME).catch(() => undefined);
  try {
    const dir = new Directory(Paths.document, "e2ee");
    if (dir.exists) dir.delete();
  } catch {
    // Already gone.
  }
}
