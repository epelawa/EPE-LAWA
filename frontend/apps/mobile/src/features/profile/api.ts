/**
 * Edit your profile from the app — the same fields and rules as the website's
 * Dashboard: name, handle, bio and profile photo.
 *
 * Text fields are written straight to `profiles` through the member's own
 * session (RLS + column grants). The photo is resized and compressed on the
 * phone (512 px, ~150 KB) and uploaded to /api/mobile/profile/avatar, which
 * stores it in the same R2 bucket as the website.
 */
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { AppError, fromSupabase } from "../../lib/errors";
import { siteRequest } from "../../lib/http";
import { supabase } from "../../lib/supabase";

export const RESERVED_HANDLES = new Set([
  "admin", "administrator", "epelawa", "epe", "support", "moderator", "mod",
  "news", "radio", "api", "staff", "system", "help", "info", "contact",
  "official", "root", "security", "editor", "publisher", "deleted",
]);

export type ProfileDraft = { displayName: string; handle: string; bio: string };

/** Same messages as the website's updateMemberProfile; null when valid. */
export function validateProfile(draft: ProfileDraft): string | null {
  const name = draft.displayName.trim();
  const handle = draft.handle.trim().toLowerCase();
  if (name.length < 1 || name.length > 60) return "Your name must be between 1 and 60 characters.";
  if (!/^[a-z0-9_]{3,24}$/.test(handle)) return "Use 3–24 letters, numbers or underscores for your handle.";
  if (RESERVED_HANDLES.has(handle)) return "That handle is reserved. Choose another one.";
  if (draft.bio.length > 280) return "Keep your bio under 280 characters.";
  return null;
}

export async function saveProfile(userId: string, draft: ProfileDraft): Promise<void> {
  const problem = validateProfile(draft);
  if (problem) throw new AppError("invalid", "profile_save", { serverMessage: problem });
  const { error, status } = await supabase()
    .from("profiles")
    .update({ display_name: draft.displayName.trim(), handle: draft.handle.trim().toLowerCase(), bio: draft.bio.trim() || null })
    .eq("user_id", userId);
  if (error) {
    if (error.code === "23505") throw new AppError("invalid", "profile_save", { serverMessage: "That handle is already in use. Choose another one." });
    throw fromSupabase(error, "profile_save", status);
  }
}

/** Square-crops (picker), resizes and compresses a photo on the phone, then uploads it. */
export async function uploadAvatar(localUri: string, accessToken: string): Promise<string> {
  const small = await manipulateAsync(localUri, [{ resize: { width: 512 } }], { compress: 0.78, format: SaveFormat.JPEG, base64: true });
  if (!small.base64) throw new AppError("invalid", "avatar_upload", { serverMessage: "That photo could not be read. Choose another one." });
  const result = await siteRequest<{ saved?: boolean; avatar_key?: string; error?: string }>("/api/mobile/profile/avatar", {
    method: "POST",
    accessToken,
    body: { image: `data:image/jpeg;base64,${small.base64}` },
    timeoutMs: 45_000,
    source: "avatar_upload",
  });
  if (!result.ok || !result.data?.saved || !result.data.avatar_key) {
    throw new AppError(result.status === 401 ? "auth" : result.status === 429 ? "rate_limited" : "invalid", "avatar_upload", {
      status: result.status,
      serverMessage: result.data?.error ?? "The photo could not be saved. Please try again.",
    });
  }
  return result.data.avatar_key;
}

export async function removeAvatar(accessToken: string): Promise<void> {
  const result = await siteRequest<{ saved?: boolean; error?: string }>("/api/mobile/profile/avatar", { method: "DELETE", accessToken, source: "avatar_remove" });
  if (!result.ok) throw new AppError("invalid", "avatar_remove", { status: result.status, serverMessage: result.data?.error ?? "Could not remove the photo." });
}
