/**
 * Storage & Data: how much this phone keeps for offline use, a size limit with
 * \"oldest unused goes first\" eviction, and Clear cache.
 *
 * What counts as cache (all of it downloads again when needed):
 *  - the offline snapshot of news, businesses and the rest (offline-cache.ts);
 *  - pictures (expo-image's disk cache — already resized by the website's
 *    resizer; smaller still with Data Saver);
 *  - downloaded chat photos, videos, voice notes and documents.
 *
 * Never touched here: the sign-in, the sealed vault (chat keys, decrypted
 * messages, drafts, the private cache), unsent messages in the outbox and their
 * attachments (chat-up, picker files), saved stories, downloaded shows and
 * settings. So Clear cache never signs you out and never loses a message.
 */
import { Directory, File, Paths } from "expo-file-system";
import { Image } from "expo-image";
import { AppState, type AppStateStatus } from "react-native";
import { offlineCacheBytes } from "./offline-cache";
import { readJson, writeJson } from "./storage";
import { usePrefs } from "../features/library/prefs";

const MEDIA_DIR = "chat-media";
const USE_FILE = "cache-last-used.v1";
/** Folders inside the app's cache folder that must survive (unsent attachments). */
const KEEP = new Set(["chat-up", "ImagePicker", "ImageManipulator", "DocumentPicker", "Camera", "ExpoAudio", "Audio"]);

type Entry = { file: File; size: number; usedAt: number };

let lastUsed: Record<string, number> = {};
let usedLoaded = false;
let usedTimer: ReturnType<typeof setTimeout> | null = null;

async function loadUsed(): Promise<void> {
  if (usedLoaded) return;
  usedLoaded = true;
  lastUsed = (await readJson<Record<string, number>>(USE_FILE, {})) ?? {};
}

/** A downloaded chat file was shown: it's \"recently used\" and leaves last. */
export function touchCachedFile(name: string): void {
  lastUsed[name] = Date.now();
  if (usedTimer) return;
  usedTimer = setTimeout(() => {
    usedTimer = null;
    void writeJson(USE_FILE, lastUsed);
  }, 5_000);
}

function modified(file: File): number {
  try {
    const info = (file as unknown as { info?: () => { modificationTime?: number } }).info?.();
    return info?.modificationTime ?? 0;
  } catch {
    return 0;
  }
}

function walk(dir: Directory, skipKept: boolean, out: Entry[] = []): Entry[] {
  try {
    if (!dir.exists) return out;
    for (const entry of dir.list()) {
      if (entry instanceof Directory) {
        if (skipKept && KEEP.has(entry.name)) continue;
        walk(entry, false, out);
      } else if (entry instanceof File) {
        out.push({ file: entry, size: entry.size ?? 0, usedAt: lastUsed[entry.name] ?? modified(entry) });
      }
    }
  } catch {
    // Unreadable folder: skipped.
  }
  return out;
}

export type CacheUsage = { total: number; media: number; pictures: number; offline: number };

/** What the cache uses right now (bytes). Pictures = everything else in the app's cache folder. */
export async function cacheUsage(): Promise<CacheUsage> {
  await loadUsed();
  const all = walk(new Directory(Paths.cache), true);
  const mediaDir = new Directory(Paths.cache, MEDIA_DIR).uri;
  const media = all.filter((e) => e.file.uri.startsWith(mediaDir)).reduce((s, e) => s + e.size, 0);
  const rest = all.reduce((s, e) => s + e.size, 0) - media;
  const offline = offlineCacheBytes();
  return { total: media + rest + offline, media, pictures: Math.max(0, rest), offline };
}

/**
 * Keeps the cache under the limit chosen in Storage & Data: downloaded chat
 * files go first, least recently used first; if that isn't enough the picture
 * cache is emptied (pictures download again when shown).
 */
export async function enforceCacheLimit(): Promise<void> {
  const limit = usePrefs.getState().cacheLimitMb * 1_048_576;
  const usage = await cacheUsage();
  if (usage.total <= limit) {
    // Under the limit: nothing to delete, but stamps of files that are gone still go.
    const before = Object.keys(lastUsed).length;
    pruneUsed(new Set(walk(new Directory(Paths.cache, MEDIA_DIR), false).map((e) => e.file.name)));
    if (Object.keys(lastUsed).length !== before) void writeJson(USE_FILE, lastUsed);
    return;
  }
  const target = limit * 0.8;
  let total = usage.total;
  const files = walk(new Directory(Paths.cache, MEDIA_DIR), false).sort((a, b) => a.usedAt - b.usedAt);
  for (const entry of files) {
    if (total <= target) break;
    try {
      entry.file.delete();
      delete lastUsed[entry.file.name];
      total -= entry.size;
    } catch {
      // In use: try the next one.
    }
  }
  if (total > target) await Image.clearDiskCache().catch(() => undefined);
  pruneUsed(new Set(walk(new Directory(Paths.cache, MEDIA_DIR), false).map((e) => e.file.name)));
  void writeJson(USE_FILE, lastUsed);
}

/** At most this many "last used" stamps are kept (newest first); files that are gone lose theirs. */
export const MAX_USED_ENTRIES = 2_000;

/** Drops stamps for deleted files and keeps the list bounded (pure, for tests). */
export function prunedUsed(used: Record<string, number>, present: ReadonlySet<string>, max = MAX_USED_ENTRIES): Record<string, number> {
  const kept = Object.entries(used).filter(([name]) => present.has(name)).sort((a, b) => b[1] - a[1]).slice(0, max);
  return Object.fromEntries(kept);
}

function pruneUsed(present: ReadonlySet<string>): void {
  lastUsed = prunedUsed(lastUsed, present);
}

/** The size limit is checked again when the app goes to the background, at most this often. */
export const ENFORCE_EVERY_MS = 30 * 60 * 1000;
let lastEnforced = 0;
let watching = false;

/**
 * Keeps the app light during long sessions: the cache limit is checked again each
 * time the app is put away (throttled), and when the phone runs low on memory the
 * pictures held in memory and the chat copies kept in memory are let go (both come
 * back from disk when needed).
 */
export function watchCache(onLowMemory?: () => void): void {
  if (watching) return;
  watching = true;
  lastEnforced = Date.now();
  AppState.addEventListener("change", (status: AppStateStatus) => {
    if (status !== "background" || Date.now() - lastEnforced < ENFORCE_EVERY_MS) return;
    lastEnforced = Date.now();
    void enforceCacheLimit().catch(() => undefined);
  });
  AppState.addEventListener("memoryWarning", () => {
    try { void Image.clearMemoryCache(); } catch { /* nothing held */ }
    onLowMemory?.();
  });
}

/** Pictures in memory and downloaded chat files (the offline snapshot is cleared by clearOfflineData). */
export async function clearCachedFiles(): Promise<boolean> {
  let complete = true;
  try { if (!await Image.clearDiskCache()) complete = false; } catch { complete = false; }
  try { if (!await Image.clearMemoryCache()) complete = false; } catch { complete = false; }
  try {
    const dir = new Directory(Paths.cache, MEDIA_DIR);
    if (dir.exists) await dir.delete();
  } catch {
    complete = false;
  }
  lastUsed = {};
  void writeJson(USE_FILE, lastUsed);
  return complete;
}

export function formatSize(bytes: number): string {
  if (bytes >= 1_073_741_824) return `${(bytes / 1_073_741_824).toFixed(1)} GB`;
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return bytes > 0 ? `${bytes} B` : "0 MB";
}
