import "server-only";

import { amzDateOf, presignUrl } from "./r2-presign";
import { deleteMediaObject, getMediaObject } from "./media-r2";

/**
 * Staff photos can go straight from the browser to storage (R2) instead of
 * through the form. The browser shrinks the photo, asks for a signed upload
 * address (valid five minutes, one object, WebP only), sends the photo there and
 * the form then carries only the object's name in "<field>__staged". The server
 * reads that object back and runs it through the same checks and storage path as
 * a normal upload, then deletes the staged copy.
 *
 * Off unless R2_DIRECT_UPLOADS=1 and the R2 S3 keys are set, because the bucket
 * must first allow uploads from the site (a CORS rule in Cloudflare). While off,
 * every form sends the photo itself, exactly as before.
 */
export const STAGED_PREFIX = "incoming/";
export const STAGED_MAX_BYTES = 10_485_760;
const STAGED_KEY = /^incoming\/\d{4}\/\d{2}\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.webp$/;
const EXPIRES_SECONDS = 300;

type DirectConfig = { account: string; bucket: string; accessKeyId: string; secretAccessKey: string };

export function directUploadConfig(env: NodeJS.ProcessEnv = process.env): DirectConfig | null {
  if (env.R2_DIRECT_UPLOADS?.trim() !== "1") return null;
  const account = env.R2_ACCOUNT_ID?.trim();
  const bucket = env.R2_BUCKET_PUBLIC?.trim();
  const accessKeyId = env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY?.trim();
  if (!account || !bucket || !accessKeyId || !secretAccessKey || !/^[a-f0-9]{32}$/i.test(account)) return null;
  return { account, bucket, accessKeyId, secretAccessKey };
}

export function isStagedKey(key: string): boolean {
  return STAGED_KEY.test(key);
}

/** A signed PUT address for one new WebP object under incoming/. */
export function stagedUploadTarget(config: DirectConfig, now = new Date(), id: string = crypto.randomUUID()): { url: string; key: string } {
  const key = `${STAGED_PREFIX}${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${id}.webp`;
  const url = presignUrl({
    method: "PUT",
    host: `${config.account}.r2.cloudflarestorage.com`,
    path: `/${config.bucket}/${key}`,
    region: "auto",
    service: "s3",
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    amzDate: amzDateOf(now),
    expiresSeconds: EXPIRES_SECONDS,
    headers: { "content-type": "image/webp" },
  });
  return { url, key };
}

/** Whether the form carries a photo for `name` (sent with it, or staged); reads nothing. */
export function hasUploadedFile(form: FormData, name: string): boolean {
  const staged = form.get(`${name}__staged`);
  if (typeof staged === "string" && staged) return isStagedKey(staged);
  const value = form.get(name);
  return value instanceof File && value.size > 0 && value.name.trim() !== "";
}

/**
 * The photo a form sent for `name`: either the file itself, or the staged object
 * the browser uploaded directly. Returns null when there is neither (or the staged
 * object is missing, too large or not a WebP), so callers keep their "no new photo"
 * path. The staged copy is removed once it has been read, so call this once per
 * request (use hasUploadedFile for a presence check).
 */
export async function uploadedFile(form: FormData, name: string): Promise<File | null> {
  const staged = form.get(`${name}__staged`);
  if (typeof staged === "string" && staged) {
    if (!isStagedKey(staged)) return null;
    const object = await getMediaObject("public", staged, STAGED_MAX_BYTES);
    void deleteMediaObject("public", staged).catch(() => undefined);
    if (!object) return null;
    const bytes = new Uint8Array(object.bytes);
    // RIFF....WEBP: anything else is refused (the normal checks then run on it as well).
    const isWebp = bytes.length > 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
    if (!isWebp) return null;
    return new File([object.bytes], staged.split("/").pop() ?? "photo.webp", { type: "image/webp" });
  }
  const value = form.get(name);
  return value instanceof File && value.size > 0 && value.name.trim() !== "" ? value : null;
}
