import { createClient } from "@supabase/supabase-js";
import { publicConfig } from "../../../../../lib/supabase";
import { deleteMediaObject, storeAvatarDataUrl } from "../../../../../lib/media-r2";
import { deleteOwnedAvatar, registerAvatar } from "../../../../../lib/avatar-ownership";
import { formRateAllowance, formRateLimitedMessage, formRateUnavailableMessage } from "../../../../../lib/form-server";
import { timedGlobal } from "../../../../../lib/timed-fetch";

export const runtime = "nodejs";

/**
 * Mobile profile photo upload: the same storage and rules as the website's
 * Dashboard "Profile photo" form (`updateMemberAvatar`).
 *
 * The app sends its own Supabase access token as a bearer JWT and a phone-
 * compressed image as a data URL. The profile row is updated through that
 * session, so RLS (owner-only, avatar_key column grant) decides the write. The
 * stored object is first registered to the member (server-owned record): the
 * profile trigger refuses any key not registered to them, and an old photo is
 * deleted from storage only when the record says they uploaded it.
 * Limited to 6 uploads per member per hour-window.
 */

const MAX_BYTES = 3 * 1024 * 1024; // data-URL text; the app sends ~200–600 KB
const NO_STORE = { "cache-control": "no-store" };

function reply(status: number, body: Record<string, unknown>) {
  return Response.json(body, { status, headers: NO_STORE });
}

function bearer(request: Request): string | null {
  const match = /^Bearer\s+(.+)$/i.exec((request.headers.get("authorization") ?? "").trim());
  const token = match?.[1]?.trim();
  return token && token.length > 20 ? token : null;
}

function memberClient(jwt: string) {
  const { url, key } = publicConfig();
  return createClient(url, key, {
    global: timedGlobal({ Authorization: `Bearer ${jwt}` }),
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export async function POST(request: Request): Promise<Response> {
  const jwt = bearer(request);
  if (!jwt) return reply(401, { saved: false, error: "Sign in to change your profile photo." });
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > MAX_BYTES) return reply(413, { saved: false, error: "That photo is too large. Choose a smaller one." });

  let image: string | null = null;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BYTES) return reply(413, { saved: false, error: "That photo is too large. Choose a smaller one." });
    const parsed = JSON.parse(raw) as { image?: unknown };
    image = typeof parsed.image === "string" && parsed.image.startsWith("data:image/") ? parsed.image : null;
  } catch {
    image = null;
  }
  if (!image) return reply(400, { saved: false, error: "Choose a photo before saving." });

  const db = memberClient(jwt);
  let userId: string;
  try {
    const { data, error } = await db.auth.getUser(jwt);
    if (error || !data.user) return reply(401, { saved: false, error: "Sign in to change your profile photo." });
    userId = data.user.id;
  } catch {
    return reply(503, { saved: false, error: formRateUnavailableMessage });
  }

  if (!(await formRateAllowance("mobile_avatar_upload", 6))) return reply(429, { saved: false, error: formRateLimitedMessage });

  const stored = await storeAvatarDataUrl(image, "avatar");
  if ("error" in stored) {
    if (stored.error === "unconfigured") return reply(503, { saved: false, error: "Photo storage is not connected yet." });
    if (stored.error === "unavailable") return reply(503, { saved: false, error: "The photo could not be stored right now. Try again in a moment." });
    return reply(400, { saved: false, error: "That image could not be used. Choose a JPEG, PNG or WebP photo." });
  }

  if (!(await registerAvatar(userId, stored.key))) {
    await deleteMediaObject(stored.key).catch(() => undefined);
    return reply(503, { saved: false, error: "We couldn’t save your profile photo. Please try again." });
  }
  const { data: before } = await db.from("profiles").select("avatar_key").eq("user_id", userId).maybeSingle();
  const { data: updated, error } = await db.from("profiles").update({ avatar_key: stored.key }).eq("user_id", userId).select("avatar_key").maybeSingle();
  if (error || !updated) {
    // A timeout can hide an update that did commit: only delete the new photo
    // when the profile is confirmed not to point at it.
    const check = await db.from("profiles").select("avatar_key").eq("user_id", userId).maybeSingle();
    const current = (check.data as { avatar_key?: string | null } | null)?.avatar_key;
    if (!check.error && current === stored.key) return reply(200, { saved: true, avatar_key: stored.key });
    if (!check.error) await deleteOwnedAvatar(userId, stored.key);
    return reply(503, { saved: false, error: "We couldn’t save your profile photo. Please try again." });
  }
  // Remove the photo it replaced so old avatars don't pile up in storage.
  const previous = (before as { avatar_key?: string | null } | null)?.avatar_key;
  if (previous && previous !== stored.key) await deleteOwnedAvatar(userId, previous);
  return reply(200, { saved: true, avatar_key: stored.key });
}

/** Remove the profile photo (back to initials). */
export async function DELETE(request: Request): Promise<Response> {
  const jwt = bearer(request);
  if (!jwt) return reply(401, { saved: false, error: "Sign in to change your profile photo." });
  const db = memberClient(jwt);
  const { data, error } = await db.auth.getUser(jwt);
  if (error || !data.user) return reply(401, { saved: false, error: "Sign in to change your profile photo." });
  const { data: before } = await db.from("profiles").select("avatar_key").eq("user_id", data.user.id).maybeSingle();
  const { error: writeError } = await db.from("profiles").update({ avatar_key: null }).eq("user_id", data.user.id);
  if (writeError) return reply(503, { saved: false, error: "We couldn’t remove your photo. Please try again." });
  const previous = (before as { avatar_key?: string | null } | null)?.avatar_key;
  await deleteOwnedAvatar(data.user.id, previous);
  return reply(200, { saved: true, avatar_key: null });
}
