import "server-only";
import { formAdminClient } from "./form-server";
import { deleteMediaObject } from "./media-r2";

/**
 * Who uploaded each profile photo, kept by the server (service role only; see
 * migration 20270114094000). The profile trigger refuses an avatar_key that is
 * not registered to the same member, and the server deletes an R2 object only
 * when this record names the member as its owner.
 */

/** Record a freshly stored avatar as the member's own, before the profile points at it. */
export async function registerAvatar(userId: string, key: string): Promise<boolean> {
  try {
    const db = formAdminClient();
    const { error } = await db.from("member_avatar_objects").insert({ key, user_id: userId });
    return !error;
  } catch {
    return false;
  }
}

/**
 * Delete a photo from storage only if this member uploaded it; anything else
 * (another member's photo, a news cover, a forged key) is left untouched.
 */
export async function deleteOwnedAvatar(userId: string, key: string | null | undefined, ownershipVerified = false): Promise<boolean> {
  if (!key) return false;
  try {
    const db = formAdminClient();
    if (!ownershipVerified) {
      const { data, error } = await db.from("member_avatar_objects").select("user_id").eq("key", key).maybeSingle();
      if (error || !data || (data as { user_id?: string }).user_id !== userId) return false;
    }
    const removed = await deleteMediaObject(key).catch(() => false);
    if (removed) await db.from("member_avatar_objects").delete().eq("key", key).eq("user_id", userId);
    return removed;
  } catch {
    return false;
  }
}
