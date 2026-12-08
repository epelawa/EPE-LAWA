"use server";

import { createStaffClient } from "./supabase";
import { STAGED_PREFIX, directUploadConfig, stagedUploadTarget } from "./staged-upload";
import { putMediaObject } from "./media-r2";

/**
 * A signed address for sending one shrunk staff photo straight to storage, or
 * null (send it with the form as usual) when direct uploads are off or the
 * person is not active staff.
 */
export async function requestStagedUpload(contentType: string, size: number): Promise<{ url: string; key: string } | null> {
  const config = directUploadConfig();
  if (!config) return null;
  if (contentType !== "image/webp" || !Number.isSafeInteger(size) || size < 1 || size > 10_485_760) return null;
  try {
    const db = await createStaffClient();
    const { data, error } = await db.rpc("staff_my_capabilities");
    if (error || !Array.isArray(data) || data.length === 0) return null;
  } catch {
    return null;
  }
  return stagedUploadTarget(config);
}

/** Largest photo the app may relay through the server (the request limit is 3 MB of base64). */
const RELAY_MAX_BYTES = 2_100_000;

/**
 * Fallback for the app when storage refuses its direct upload: the shrunk WebP comes through
 * this server and is written to the same incoming/ name with the server's own storage access
 * (the path every other server upload uses), so the form can carry `<field>__staged` as usual.
 * Active staff only; WebP only; returns a short reason when it cannot be stored.
 */
export async function relayStagedUpload(bytes: Uint8Array): Promise<{ key: string } | { error: "staff" | "format" | "too_large" | "unconfigured" | "unavailable" }> {
  if (bytes.byteLength > RELAY_MAX_BYTES) return { error: "too_large" };
  const isWebp = bytes.byteLength > 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
  if (!isWebp) return { error: "format" };
  try {
    const db = await createStaffClient();
    const { data, error } = await db.rpc("staff_my_capabilities");
    if (error || !Array.isArray(data) || data.length === 0) return { error: "staff" };
  } catch {
    return { error: "staff" };
  }
  const now = new Date();
  const key = `${STAGED_PREFIX}${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${crypto.randomUUID()}.webp`;
  const written = await putMediaObject("public", key, bytes, "image/webp");
  if (written.state !== "ready") return { error: written.state };
  return { key: written.key };
}
