import "server-only";

import { createStaffClient } from "../../lib/supabase";
import { removeObject, replaceObject } from "../../lib/storage-r2";

export const MAX_MANAGED_VIDEO_BYTES = 20 * 1024 * 1024;
export const MAX_MANAGED_ANIMATION_BYTES = 5 * 1024 * 1024;

const VIDEO_TYPES = new Set(["video/mp4", "video/webm"]);
const ANIMATION_TYPES = new Set(["image/gif", "image/webp", "image/apng"]);

function ascii(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.subarray(start, end));
}

function hasChunk(bytes: Uint8Array, name: string): boolean {
  const target = ascii(bytes, 0, bytes.length);
  return target.includes(name);
}

function validSignature(bytes: Uint8Array, mime: string): boolean {
  if (mime === "video/mp4") return ascii(bytes, 4, 8) === "ftyp";
  if (mime === "video/webm") return bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  if (mime === "image/gif") return ascii(bytes, 0, 6) === "GIF87a" || ascii(bytes, 0, 6) === "GIF89a";
  if (mime === "image/webp") return ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP";
  if (mime === "image/apng") {
    const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    return signature.every((value, index) => bytes[index] === value) && hasChunk(bytes, "acTL");
  }
  return false;
}

function extensionFor(mime: string): string {
  if (mime === "video/mp4") return "mp4";
  if (mime === "video/webm") return "webm";
  if (mime === "image/gif") return "gif";
  if (mime === "image/webp") return "webp";
  return "apng";
}

export async function uploadManagedMedia(file: File, kind: "video" | "animation", form: FormData): Promise<{ key: string }> {
  const db = await createStaffClient();
  const [capability, fullAdmin] = await Promise.all([
    db.rpc("has_capability", { p_capability: "site.content" }),
    db.rpc("staff_full_admin"),
  ]);
  if ((capability.error && fullAdmin.error) || (capability.data !== true && fullAdmin.data !== true)) throw new Error("not_allowed");
  if (!(file instanceof File) || file.size <= 0) throw new Error("file_required");
  const mime = file.type.toLowerCase();
  const allowed = kind === "video" ? VIDEO_TYPES : ANIMATION_TYPES;
  const maximum = kind === "video" ? MAX_MANAGED_VIDEO_BYTES : MAX_MANAGED_ANIMATION_BYTES;
  if (!allowed.has(mime) || file.size > maximum) throw new Error("file_invalid");
  if (!file.name.toLowerCase().endsWith(`.${extensionFor(mime)}`)) throw new Error("file_invalid");
  const title = String(form.get("media_title") ?? form.get("title") ?? "").trim();
  const rights = String(form.get("media_rights") ?? "").trim();
  const alt = String(form.get("media_alt") ?? title).trim();
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!validSignature(bytes, mime)) throw new Error("file_signature_invalid");
  const key = `media/managed-content/${crypto.randomUUID()}.${extensionFor(mime)}`;
  if (!await replaceObject("public", key, bytes, mime)) throw new Error("storage_unavailable");
  const result = await Promise.resolve(db.rpc("managed_media_register", {
    p_kind: kind,
    p_object_key: key,
    p_mime_type: mime,
    p_byte_size: bytes.byteLength,
    p_alt_text: alt,
    p_title: title,
    p_rights_note: rights,
  })).catch(async (error: unknown) => {
    await removeObject("public", key).catch(() => false);
    throw error;
  });
  if (result.error) {
    await removeObject("public", key).catch(() => false);
    throw new Error("register_failed");
  }
  return { key };
}
