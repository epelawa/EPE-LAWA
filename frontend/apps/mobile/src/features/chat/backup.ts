/**
 * Encrypted chat backup and restore (Settings → Storage & Data → Chat backup).
 *
 * What is backed up: the recent messages of every chat kept on this phone (the
 * sealed snapshots, up to 40 per chat — including encrypted chats, already
 * decrypted on this phone) and unsent drafts. Before it leaves the phone it is
 * sealed with AES-256-GCM under a key made from a backup password the member
 * chooses (PBKDF2-SHA256, random salt). The server (`e2ee_backups`, one row per
 * member) only ever stores ciphertext; without the password nobody — including
 * Epe Lawa — can read it. A lost password means the backup cannot be restored.
 *
 * Keys of encrypted chats are not part of it: a new phone gets its own keys and
 * is approved from another device (or by email code).
 *
 * Automatic daily / weekly backups reuse the key made from the password, kept in
 * the Keychain / Keystore on this phone only, and forgotten on sign-out.
 */
import * as SecureStore from "expo-secure-store";
import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync, getRandomBytes } from "expo-crypto";
import { supabase } from "../../lib/supabase";
import { AppError, fromSupabase } from "../../lib/errors";
import { readJson, writeJson } from "../../lib/storage";
import { fromBase64, toArrayBuffer, toBase64, utf8Decode, utf8Encode } from "./crypto/bytes";
import { listSealed, readSealed, writeSealed } from "./crypto/vault";
import type { ChatSnapshot } from "./snapshot";

const KEY_NAME = "epelawa.chat-backup.key.v1";
const META_FILE = "chat-backup-meta.v1";
const ITERATIONS = 60_000;
/** The server's limit is 2.8 MB of text; keep room for the base64 overhead. */
const MAX_PLAIN_CHARS = 1_900_000;
export const BACKUP_PASSWORD_MIN = 8;

type Kdf = { alg: "pbkdf2-sha256"; iter: number; salt: string; v: 1 };
type Payload = { v: 1; at: string; snapshots: Record<string, ChatSnapshot>; drafts: Record<string, string> };
type Meta = { lastBackupAt: string | null; userId: string | null };

type Subtle = {
  importKey: (format: string, data: ArrayBuffer, alg: unknown, extractable: boolean, usages: string[]) => Promise<unknown>;
  deriveBits: (alg: unknown, key: unknown, length: number) => Promise<ArrayBuffer>;
};

async function subtle(): Promise<Subtle> {
  // The pure-JS WebCrypto bundled with the Signal library (same as the chat encryption).
  await import("./crypto/polyfill");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const msr = require("@privacyresearch/libsignal-protocol-typescript/lib/msrcrypto") as { subtle: Subtle };
  return msr.subtle;
}

async function deriveKey(password: string, kdf: Kdf): Promise<Uint8Array> {
  const api = await subtle();
  const base = await api.importKey("raw", toArrayBuffer(utf8Encode(password)), { name: "PBKDF2" }, false, ["deriveBits"]);
  const bits = await api.deriveBits({ name: "PBKDF2", hash: { name: "SHA-256" }, salt: toArrayBuffer(fromBase64(kdf.salt)), iterations: kdf.iter }, base, 256);
  return new Uint8Array(bits);
}

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error, status } = await supabase().rpc(name, args);
  if (error) throw fromSupabase(error, name, status);
  return data as T;
}

async function userId(): Promise<string> {
  const { data } = await supabase().auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new AppError("auth", "chat_backup", { serverMessage: "Sign in to back up your chats." });
  return id;
}

export async function readBackupMeta(): Promise<Meta> {
  const meta = await readJson<Meta>(META_FILE, { lastBackupAt: null, userId: null });
  return meta ?? { lastBackupAt: null, userId: null };
}

async function writeMeta(meta: Meta): Promise<void> {
  await writeJson(META_FILE, meta);
}

/** The last backup date from the server (also refreshes the copy kept on the phone). */
export async function backupStatus(): Promise<{ lastBackupAt: string | null; autoReady: boolean }> {
  const id = await userId();
  const row = await rpc<{ updated_at?: string } | null>("e2ee_backup_get");
  const lastBackupAt = row?.updated_at ?? null;
  await writeMeta({ lastBackupAt, userId: id });
  const saved = await SecureStore.getItemAsync(KEY_NAME).catch(() => null);
  return { lastBackupAt, autoReady: Boolean(saved && saved.startsWith(`${id}:`)) };
}

async function collect(): Promise<string> {
  const snapshots: Record<string, ChatSnapshot> = {};
  for (const name of listSealed("snap-")) {
    const snapshot = await readSealed<ChatSnapshot | null>(name, null).catch(() => null);
    if (snapshot && Array.isArray(snapshot.messages)) snapshots[name.slice(5)] = snapshot;
  }
  const drafts = await readSealed<Record<string, string>>("chat-drafts", {}).catch(() => ({}));
  const payload: Payload = { v: 1, at: new Date().toISOString(), snapshots, drafts: drafts ?? {} };
  let text = JSON.stringify(payload);
  // Too big: keep fewer messages per chat, then drop the chats seen longest ago.
  if (text.length > MAX_PLAIN_CHARS) {
    for (const id of Object.keys(snapshots)) snapshots[id] = { ...snapshots[id], messages: snapshots[id].messages.slice(0, 15) };
    text = JSON.stringify(payload);
  }
  const order = Object.keys(snapshots).sort((a, b) => (snapshots[a].at ?? 0) - (snapshots[b].at ?? 0));
  while (text.length > MAX_PLAIN_CHARS && order.length) {
    delete snapshots[order.shift() as string];
    text = JSON.stringify(payload);
  }
  return text;
}

async function upload(id: string, keyBytes: Uint8Array, kdf: Kdf): Promise<string> {
  const key = await AESEncryptionKey.import(keyBytes);
  const sealed = await aesEncryptAsync(utf8Encode(await collect()), key);
  const ciphertext = toBase64(await sealed.combined("bytes"));
  await rpc("e2ee_backup_put", { p_ciphertext: ciphertext, p_kdf: kdf });
  const at = new Date().toISOString();
  await writeMeta({ lastBackupAt: at, userId: id });
  return at;
}

/** Backs up now with this password; the key is kept on this phone for automatic backups. */
export async function backUpWithPassword(password: string): Promise<string> {
  if (password.length < BACKUP_PASSWORD_MIN) throw new AppError("invalid", "chat_backup", { serverMessage: `Use at least ${BACKUP_PASSWORD_MIN} characters.` });
  const id = await userId();
  const kdf: Kdf = { alg: "pbkdf2-sha256", iter: ITERATIONS, salt: toBase64(getRandomBytes(16)), v: 1 };
  const keyBytes = await deriveKey(password, kdf);
  const at = await upload(id, keyBytes, kdf);
  await SecureStore.setItemAsync(KEY_NAME, `${id}:${toBase64(keyBytes)}:${JSON.stringify(kdf)}`, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
  return at;
}

/** Automatic backup with the saved key; false when there is no saved key for this member. */
export async function backUpSilently(): Promise<boolean> {
  const id = await userId();
  const saved = await SecureStore.getItemAsync(KEY_NAME).catch(() => null);
  if (!saved || !saved.startsWith(`${id}:`)) return false;
  const [, key, ...rest] = saved.split(":");
  const kdf = JSON.parse(rest.join(":")) as Kdf;
  await upload(id, fromBase64(key), kdf);
  return true;
}

/** Restores chats from the backup. Chats already on this phone keep their newer copy. */
export async function restoreBackup(password: string): Promise<{ chats: number }> {
  const id = await userId();
  const row = await rpc<{ ciphertext?: string; kdf?: Kdf } | null>("e2ee_backup_get");
  if (!row?.ciphertext || !row.kdf) throw new AppError("not_found", "chat_backup", { serverMessage: "There's no chat backup for this account yet." });
  const keyBytes = await deriveKey(password, row.kdf);
  let payload: Payload;
  try {
    const plain = await aesDecryptAsync(AESSealedData.fromCombined(fromBase64(row.ciphertext)), await AESEncryptionKey.import(keyBytes), { output: "bytes" });
    payload = JSON.parse(utf8Decode(plain)) as Payload;
  } catch {
    throw new AppError("invalid", "chat_backup", { serverMessage: "That backup password isn't right." });
  }
  let chats = 0;
  for (const [conversation, snapshot] of Object.entries(payload.snapshots ?? {})) {
    if (!/^[0-9a-f-]{36}$/i.test(conversation) || !Array.isArray(snapshot?.messages)) continue;
    const current = await readSealed<ChatSnapshot | null>(`snap-${conversation}`, null).catch(() => null);
    if (current && (current.at ?? 0) >= (snapshot.at ?? 0)) continue;
    await writeSealed(`snap-${conversation}`, snapshot);
    chats += 1;
  }
  const drafts = await readSealed<Record<string, string>>("chat-drafts", {}).catch(() => ({}));
  await writeSealed("chat-drafts", { ...(payload.drafts ?? {}), ...(drafts ?? {}) });
  await SecureStore.setItemAsync(KEY_NAME, `${id}:${toBase64(keyBytes)}:${JSON.stringify(row.kdf)}`, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
  return { chats };
}

export async function deleteBackup(): Promise<void> {
  const id = await userId();
  await rpc("e2ee_backup_delete");
  await SecureStore.deleteItemAsync(KEY_NAME).catch(() => undefined);
  await writeMeta({ lastBackupAt: null, userId: id });
}

/** Sign-out: the saved backup key and date leave the phone (the backup itself stays on the server). */
export async function forgetBackupKey(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY_NAME).catch(() => undefined);
  await writeMeta({ lastBackupAt: null, userId: null });
}
