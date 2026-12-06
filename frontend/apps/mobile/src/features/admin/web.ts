/**
 * Runs the website's own admin actions from the app (POST /api/mobile/admin,
 * action "web.run"). The app sends the same fields the website form sends; the
 * server checks the person's role, runs the website action with their token and
 * answers with a plain sentence. Photos are shrunk to WebP on the phone, sent
 * straight to storage with a short-lived signed address, and only the storage
 * key travels with the form (`<field>__staged`), exactly like the website.
 */
import * as ImagePicker from "expo-image-picker";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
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
export async function webView<T>(name: "view.backups" | "view.storage" | "view.ai"): Promise<T> {
  const result = await adminAction<{ ok: boolean; message?: string } & Record<string, unknown>>(name, {}, 45_000);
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

/**
 * Shrinks the photo to WebP and uploads it to storage. Returns the staged key to
 * send as `<field>__staged`. The server checks the file again before keeping it.
 */
export async function uploadPhoto(photo: PickedPhoto): Promise<string> {
  const longest = Math.max(photo.width, photo.height);
  const resize = longest > MAX_SIDE ? [{ resize: photo.width >= photo.height ? { width: MAX_SIDE } : { height: MAX_SIDE } }] : [];
  const shrunk = await manipulateAsync(photo.uri, resize, { compress: 0.82, format: SaveFormat.WEBP });
  const blob = await (await fetch(shrunk.uri)).blob();
  if (blob.size > 10_000_000) throw new AdminError("This photo is still larger than 10 MB after shrinking. Choose a smaller one.");
  const target = await adminAction<{ ok: boolean; url?: string; key?: string; message?: string }>("web.upload", { bytes: blob.size });
  if (!target.ok || !target.url || !target.key) throw new AdminError(target.message ?? "Photo uploads are not available right now.");
  let response: Response;
  try {
    response = await fetch(target.url, { method: "PUT", headers: { "content-type": "image/webp" }, body: blob });
  } catch {
    throw new AdminError("The photo could not be sent. Check your connection and try again.");
  }
  if (!response.ok) throw new AdminError("Storage did not accept the photo. Try again in a moment.");
  return target.key;
}
