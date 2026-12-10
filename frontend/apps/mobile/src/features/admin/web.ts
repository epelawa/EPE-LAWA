/**
 * Runs the website's own admin actions from the app (POST /api/mobile/admin,
 * action "web.run"). The app sends the same fields the website form sends; the
 * server checks the person's role, runs the website action with their token and
 * answers with a plain sentence. Photos are shrunk to WebP on the phone, sent
 * straight to storage with a short-lived signed address (or through the server
 * when storage refuses that), and only the storage key travels with the form
 * (`<field>__staged`), exactly like the website.
 */
import * as ImagePicker from "expo-image-picker";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { File } from "expo-file-system";
import * as FileSystem from "expo-file-system/legacy";
import { adminAction, AdminError } from "./api";

export type WebFields = Record<string, string | number | boolean | null | undefined | string[]>;
export type WebResult = { ok: boolean; message: string; code?: string; detail?: Record<string, string> };

/** Runs one website admin action. Throws AdminError with a readable message when it did not go through. */
export async function webRun(name: string, fields: WebFields = {}, timeoutMs = 58_000): Promise<WebResult> {
  const result = await adminAction<WebResult & { ok: boolean }>("web.run", { name, fields }, timeoutMs);
  if (!result.ok) throw new AdminError(result.message || "That did not go through. Try again in a moment.");
  return result;
}

/** Server-side read-only views (backups list, storage use). */
export async function webView<T>(name: "view.backups" | "view.storage" | "view.ai" | "view.ai-desk" | "view.ai-run" | "view.settings", body: Record<string, unknown> = {}): Promise<T> {
  const result = await adminAction<{ ok: boolean; message?: string } & Record<string, unknown>>(name, body, 45_000);
  if (!result.ok) throw new AdminError(result.message ?? "This could not be loaded. Try again in a moment.");
  return result as unknown as T;
}

export type PickedPhoto = { uri: string; width: number; height: number };

/** Lets the person choose one photo from the phone. Null when they cancel. */
export async function pickPhoto(): Promise<PickedPhoto | null> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) throw new AdminError("Allow photo access in Settings to add a picture.");
  const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1, allowsMultipleSelection: false });
  if (picked.canceled || !picked.assets?.[0]) return null;
  const asset = picked.assets[0];
  return { uri: asset.uri, width: asset.width, height: asset.height };
}

/** Longest side of photos sent from the app; matches what the website keeps. */
const MAX_SIDE = 2000;
/** The server relay takes at most ~2.1 MB (its request limit is 3 MB of base64). */
const RELAY_MAX_BYTES = 2_000_000;

type Shrunk = { uri: string; width: number; height: number };

async function shrink(photo: { uri: string; width: number; height: number }, side: number, compress: number): Promise<Shrunk> {
  const longest = Math.max(photo.width, photo.height);
  const resize = longest > side ? [{ resize: photo.width >= photo.height ? { width: side } : { height: side } }] : [];
  return manipulateAsync(photo.uri, resize, { compress, format: SaveFormat.WEBP });
}

/**
 * Sends the file natively (expo-file-system binary upload). The earlier Blob PUT through
 * fetch could reach storage without the exact bytes and headers it signed for, which
 * showed up as "Storage did not accept the photo".
 */
async function putDirect(url: string, uri: string): Promise<boolean> {
  try {
    const result = await FileSystem.uploadAsync(url, uri, {
      httpMethod: "PUT",
      uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
      headers: { "content-type": "image/webp" },
    });
    if (result.status >= 200 && result.status < 300) return true;
    console.warn("direct photo upload refused", { status: result.status });
    return false;
  } catch {
    return false;
  }
}

/** Fallback: the shrunk WebP goes through the EPE LAWA server, which stores it the same way. */
async function relay(photo: Shrunk): Promise<string> {
  let file = photo;
  let size = new File(file.uri).size ?? 0;
  // Large photos are shrunk once more so they fit the relay.
  if (!size || size > RELAY_MAX_BYTES) { file = await shrink(photo, 1600, 0.72); size = new File(file.uri).size ?? 0; }
  if (size > RELAY_MAX_BYTES) { file = await shrink(file, 1200, 0.65); size = new File(file.uri).size ?? 0; }
  if (size > RELAY_MAX_BYTES) throw new AdminError("This photo is too large to send. Choose a smaller one.");
  const base64 = await new File(file.uri).base64();
  const stored = await adminAction<{ ok: boolean; key?: string; message?: string }>("web.upload-relay", { data: `data:image/webp;base64,${base64}` }, 60_000);
  if (!stored.ok || !stored.key) throw new AdminError(stored.message ?? "Storage did not accept the photo. Try again in a moment.");
  return stored.key;
}

/**
 * Shrinks the photo to WebP and uploads it to storage. Returns the staged key to
 * send as `<field>__staged`. The server checks the file again before keeping it.
 * Order: a direct signed upload (fast, no server time); if storage refuses it or
 * direct uploads are off, the photo is relayed through the server instead.
 */
export async function uploadPhoto(photo: PickedPhoto): Promise<string> {
  const shrunk = await shrink(photo, MAX_SIDE, 0.82);
  const size = new File(shrunk.uri).size ?? 0;
  if (size > 10_000_000) throw new AdminError("This photo is still larger than 10 MB after shrinking. Choose a smaller one.");
  let target: { ok: boolean; url?: string; key?: string; message?: string } | null = null;
  try {
    target = await adminAction<{ ok: boolean; url?: string; key?: string; message?: string }>("web.upload", { bytes: size || 1 });
  } catch (error) {
    if (error instanceof AdminError && /sign in/i.test(error.message)) throw error;
    target = null;
  }
  if (target?.ok && target.url && target.key && await putDirect(target.url, shrunk.uri)) return target.key;
  return relay(shrunk);
}
