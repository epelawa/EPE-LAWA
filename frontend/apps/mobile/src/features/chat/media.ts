/**
 * Chat attachments: private Supabase Storage bucket "chat-media", object
 * "<conversation>/<random name>". In end-to-end encrypted chats the file is
 * sealed on the phone with a fresh AES-256-GCM key before upload; the key
 * travels only inside the Signal envelope, so storage holds ciphertext.
 */
import { touchCachedFile } from "../../lib/cache-manager";
import { Directory, DownloadTask, File, Paths } from "expo-file-system";
import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync, getRandomBytes } from "expo-crypto";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { supabase } from "../../lib/supabase";
import { supabasePublicConfig } from "../../lib/config";
import { AppError } from "../../lib/errors";
import type { MediaRef } from "./api";

const BUCKET = "chat-media";
export const MAX_FILE_MB = 64;

const EXT: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/heic": "heic",
  "video/mp4": "mp4", "video/quicktime": "mov", "video/3gpp": "3gp", "audio/mp4": "m4a", "audio/m4a": "m4a", "audio/aac": "aac",
  "audio/mpeg": "mp3", "audio/ogg": "ogg", "application/pdf": "pdf", "text/plain": "txt",
  "application/msword": "doc", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.ms-powerpoint": "ppt", "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "application/zip": "zip",
};
/** Executables and scripts are never accepted as chat documents. */
const BLOCKED_EXT = /\.(apk|aab|exe|msi|bat|cmd|com|scr|js|jar|vbs|ps1|sh|dll|dmg|pkg|ipa)$/i;

export function extensionFor(mime: string | undefined, name?: string): string {
  const fromName = name?.match(/\.([a-z0-9]{1,5})$/i)?.[1]?.toLowerCase();
  return (mime && EXT[mime]) || fromName || "bin";
}

export function fileCheck(name: string | undefined, size: number | null | undefined): string | null {
  if (name && BLOCKED_EXT.test(name)) return "For safety, apps and scripts can't be sent in chats.";
  if (size != null && size > MAX_FILE_MB * 1048576) return `Files can be up to ${MAX_FILE_MB} MB.`;
  if (size === 0) return "That file is empty.";
  return null;
}

function hex(bytes: Uint8Array): string {
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0");
  return out;
}

function dir(name: string): Directory {
  const d = new Directory(Paths.cache, name);
  if (!d.exists) d.create({ intermediates: true });
  return d;
}

/** Photos are resized (longest side 2000 px) and re-encoded, which also drops location metadata. */
export async function preparePhoto(uri: string, width: number, height: number): Promise<{ uri: string; width: number; height: number }> {
  const longest = Math.max(width || 0, height || 0);
  const resize = longest > 2000 ? [{ resize: width >= height ? { width: 2000 } : { height: 2000 } }] : [];
  const out = await manipulateAsync(uri, resize, { compress: 0.8, format: SaveFormat.JPEG });
  return { uri: out.uri, width: out.width, height: out.height };
}

export type UploadInput = { uri: string; mime: string; name?: string; width?: number; height?: number; duration?: number; waveform?: number[] };

export async function uploadChatFile(conversationId: string, input: UploadInput, e2ee: boolean, onProgress?: (fraction: number) => void): Promise<MediaRef> {
  const config = supabasePublicConfig();
  const { data } = await supabase().auth.getSession();
  const token = data.session?.access_token;
  if (!config || !token) throw new AppError("auth", "chat_upload", { code: "sign_in", serverMessage: "Sign in to send files." });
  const source = new File(input.uri);
  const problem = fileCheck(input.name, source.exists ? source.size : null);
  if (problem) throw new AppError("invalid", "chat_upload", { code: "invalid", serverMessage: problem });

  const fileName = `${hex(getRandomBytes(16))}.${e2ee ? "bin" : extensionFor(input.mime, input.name)}`;
  let uploadFile = source;
  let keyText: string | undefined;
  let temp: File | null = null;
  if (e2ee) {
    const key = await AESEncryptionKey.generate();
    const sealed = await aesEncryptAsync(await source.bytes(), key);
    temp = new File(dir("chat-up"), fileName);
    if (temp.exists) temp.delete();
    temp.create();
    await temp.write(await sealed.combined("bytes"));
    uploadFile = temp;
    keyText = await key.encoded("base64");
  }
  try {
    const size = uploadFile.size;
    const result = await uploadFile.upload(`${config.url}/storage/v1/object/${BUCKET}/${conversationId}/${fileName}`, {
      httpMethod: "POST",
      headers: {
        Authorization: `Bearer ${token}`, apikey: config.key, "x-upsert": "false",
        "content-type": e2ee ? "application/octet-stream" : input.mime,
      },
      mimeType: e2ee ? "application/octet-stream" : input.mime,
      onProgress: onProgress ? ({ bytesSent, totalBytes }) => onProgress(totalBytes ? bytesSent / totalBytes : 0) : undefined,
    });
    if (result.status === 413) throw new AppError("invalid", "chat_upload", { code: "invalid", serverMessage: `Files can be up to ${MAX_FILE_MB} MB.` });
    if (result.status === 401 || result.status === 403) throw new AppError("forbidden", "chat_upload", { code: "not_member", serverMessage: "You can't send files to this chat." });
    if (result.status < 200 || result.status >= 300) throw new AppError("offline", "chat_upload", { serverMessage: "The file didn't upload. Check your connection and try again." });
    return {
      key: `chat/${conversationId}/${fileName}`, size,
      mime: input.mime, name: input.name, w: input.width, h: input.height, duration: input.duration, waveform: input.waveform, k: keyText,
    };
  } finally {
    if (temp?.exists) temp.delete();
  }
}

/** What the server may see about an attachment: E2EE chats get only the object key and size. */
export function serverMedia(media: MediaRef, e2ee: boolean): MediaRef {
  if (e2ee) return { key: media.key, size: media.size };
  const { k: _secret, ...rest } = media;
  void _secret;
  return rest;
}

const pending = new Map<string, Promise<string>>();

/** Download progress (0–1) per attachment key while it downloads, and a way to cancel it. */
const downloads = new Map<string, { progress: number; task: DownloadTask }>();
const downloadListeners = new Set<() => void>();
function notifyDownloads(): void {
  for (const listener of downloadListeners) listener();
}
export function subscribeDownloads(listener: () => void): () => void {
  downloadListeners.add(listener);
  return () => { downloadListeners.delete(listener); };
}
export function downloadProgress(key: string): number | null {
  return downloads.get(key)?.progress ?? null;
}
/** Stops a download in progress (the half-downloaded file is removed). */
export function cancelDownload(key: string): void {
  downloads.get(key)?.task.cancel();
}

async function downloadWithProgress(key: string, url: string, target: File): Promise<File> {
  const task = new DownloadTask(url, target, {
    onProgress: ({ bytesWritten, totalBytes }) => {
      const entry = downloads.get(key);
      if (!entry || totalBytes <= 0) return;
      entry.progress = Math.min(1, bytesWritten / totalBytes);
      notifyDownloads();
    },
  });
  downloads.set(key, { progress: 0, task });
  notifyDownloads();
  try {
    const file = await task.downloadAsync();
    if (!file) throw new AppError("unknown", "chat_media", { serverMessage: "Download cancelled." });
    return file;
  } catch (error) {
    try { if (target.exists) target.delete(); } catch { /* already gone */ }
    if (error instanceof AppError) throw error;
    if (task.state === "cancelled") throw new AppError("unknown", "chat_media", { code: "cancelled", serverMessage: "Download cancelled." });
    throw error;
  } finally {
    downloads.delete(key);
    notifyDownloads();
  }
}

function localTarget(media: MediaRef): File {
  const object = media.key.replace(/^chat\//, "");
  const base = object.split("/").pop() ?? "file";
  const plainName = `${base.replace(/\.[a-z0-9]+$/i, "")}.${extensionFor(media.mime, media.name)}`;
  return new File(dir("chat-media"), plainName);
}

/** The attachment's file on this phone if it was downloaded before (no network), else null. */
export function cachedMediaUri(media: MediaRef): string | null {
  try {
    const target = localTarget(media);
    if (!target.exists || (target.size ?? 0) <= 0) return null;
    touchCachedFile(target.name);
    return target.uri;
  } catch {
    return null;
  }
}

/** A local file:// URI for an attachment, downloaded (and decrypted) once and cached. */
export function localMediaUri(media: MediaRef): Promise<string> {
  const object = media.key.replace(/^chat\//, "");
  const base = object.split("/").pop() ?? "file";
  const plainName = `${base.replace(/\.[a-z0-9]+$/i, "")}.${extensionFor(media.mime, media.name)}`;
  const target = new File(dir("chat-media"), plainName);
  if (target.exists && (target.size ?? 0) > 0) {
    touchCachedFile(target.name);
    return Promise.resolve(target.uri);
  }
  const running = pending.get(media.key);
  if (running) return running;
  const job = (async () => {
    const { data, error } = await supabase().storage.from(BUCKET).createSignedUrl(object, 600);
    if (error || !data?.signedUrl) throw new AppError("not_found", "chat_media", { serverMessage: "This file is no longer available." });
    if (!media.k) {
      if (target.exists) target.delete();
      const file = await downloadWithProgress(media.key, data.signedUrl, target);
      return file.uri;
    }
    const sealedFile = new File(dir("chat-down"), base);
    if (sealedFile.exists) sealedFile.delete();
    try {
      await downloadWithProgress(media.key, data.signedUrl, sealedFile);
      const key = await AESEncryptionKey.import(media.k, "base64");
      const plain = await aesDecryptAsync(AESSealedData.fromCombined(await sealedFile.bytes()), key, { output: "bytes" });
      if (target.exists) target.delete();
      target.create();
      await target.write(plain);
      return target.uri;
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError("invalid", "chat_media", { serverMessage: "This file couldn't be opened. It may have been changed or damaged." });
    } finally {
      if (sealedFile.exists) sealedFile.delete();
    }
  })().finally(() => pending.delete(media.key));
  pending.set(media.key, job);
  return job;
}

/** Signed URL for streaming open-room media without downloading it first. */
export async function signedMediaUrl(media: MediaRef): Promise<string | null> {
  if (media.k) return localMediaUri(media);
  const { data } = await supabase().storage.from(BUCKET).createSignedUrl(media.key.replace(/^chat\//, ""), 3600);
  return data?.signedUrl ?? null;
}

/** Sign-out / account deletion: drop downloaded attachments. */
export function clearMediaCache(): void {
  for (const name of ["chat-media", "chat-up", "chat-down"]) {
    try {
      const d = new Directory(Paths.cache, name);
      if (d.exists) d.delete();
    } catch {
      // Best effort.
    }
  }
}
