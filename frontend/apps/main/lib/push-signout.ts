import { cookies } from "next/headers";
import { formAdminClient } from "./form-server";
import { endpointHash, pushCryptoReady } from "./push-crypto";
import { waitAtMost } from "./bounded-wait";

/**
 * Which browser push registration belongs to this browser.
 *
 * When a browser subscribes, the server keeps that device's lookup hash (an
 * HMAC of the endpoint, not the endpoint itself) in an httpOnly cookie. On
 * sign-out the server uses it to unlink only this browser from the member,
 * so personal alerts (messages, mentions, follows) stop reaching a shared
 * browser right away, while news and radio alerts keep working for the
 * guest. The member's other browsers and phones stay linked.
 */
export const PUSH_DEVICE_COOKIE = "epe-push-device";
const HASH = /^[a-f0-9]{64}$/;
const MAX_AGE_SECONDS = 400 * 24 * 60 * 60;

export async function rememberPushDevice(hash: string): Promise<void> {
  if (!HASH.test(hash)) return;
  try {
    (await cookies()).set(PUSH_DEVICE_COOKIE, hash, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: MAX_AGE_SECONDS,
    });
  } catch { /* Read-only cookie store: the next sync sets it. */ }
}

export async function forgetPushDevice(): Promise<void> {
  try { (await cookies()).delete(PUSH_DEVICE_COOKIE); } catch { /* nothing to clear */ }
}

/** Unlinks this browser's push registration (and any legacy copy) from the member. Never throws. */
export async function unlinkPushDevice(userId: string | null | undefined): Promise<void> {
  if (!userId || !pushCryptoReady()) return;
  let hash = "";
  try { hash = (await cookies()).get(PUSH_DEVICE_COOKIE)?.value ?? ""; } catch { return; }
  if (!HASH.test(hash)) return;
  await waitAtMost(async () => {
    const db = formAdminClient();
    await db.from("web_push_devices").update({ user_id: null, updated_at: new Date().toISOString() }).eq("endpoint_hash", hash).eq("user_id", userId);
    // Legacy member rows hold the endpoint in clear: remove the one for this browser.
    const legacy = await db.from("push_subscriptions").select("id,endpoint").eq("user_id", userId).limit(20);
    const ids = (legacy.data ?? [])
      .filter((row) => typeof row.endpoint === "string" && endpointHash(row.endpoint) === hash)
      .map((row) => row.id as string);
    if (ids.length) await db.from("push_subscriptions").delete().in("id", ids);
  }, 2000);
}
