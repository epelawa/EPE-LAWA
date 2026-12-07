import { createHash, randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { publicConfig } from "../../../../../lib/supabase";
import { formRateAllowance, formRateLimitedMessage, formRateUnavailableMessage } from "../../../../../lib/form-server";
import { timedGlobal } from "../../../../../lib/timed-fetch";

export const runtime = "nodejs";

/**
 * Mobile push device registration (docs/mobile/STAGE-2-IMPLEMENTATION-PLAN.md §5/§6).
 *
 * The app sends its own Supabase access token as a bearer JWT; the row is written
 * through that session so RLS (owner-only) decides everything. No privileged key
 * ever touches this route, and guests have nothing to register. Nothing here
 * sends a notification — delivery needs owner-provisioned FCM credentials and
 * stays dormant until then.
 */

const EXPO_TOKEN = /^ExponentPushToken\[[A-Za-z0-9_-]{8,}\]$/;
const PLATFORMS = new Set(["android", "ios"]);
const MAX_BYTES = 4 * 1024;
const NO_STORE = { "cache-control": "no-store" };

function error(status: number, message: string) {
  return Response.json({ saved: false, error: message }, { status, headers: NO_STORE });
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  if (!request.body) return null;
  const raw = await request.text();
  if (raw.length > MAX_BYTES) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function bearer(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim();
  return token && token.length > 20 ? token : null;
}

/** A Supabase client that speaks with the member's own JWT, so RLS applies. */
function memberClient(jwt: string) {
  const { url, key } = publicConfig();
  return createClient(url, key, {
    global: timedGlobal({ Authorization: `Bearer ${jwt}` }),
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export async function POST(request: Request): Promise<Response> {
  const jwt = bearer(request);
  if (!jwt) return error(401, "Sign in to register this device for notifications.");

  const record = await readJson(request);
  if (!record) return error(400, "Invalid request.");
  const token = typeof record.token === "string" && EXPO_TOKEN.test(record.token) ? record.token : null;
  if (!token) return error(400, "Invalid request.");
  const platform = typeof record.platform === "string" && PLATFORMS.has(record.platform) ? record.platform : "android";
  const appVersion = typeof record.appVersion === "string" && record.appVersion.length <= 40 ? record.appVersion : null;
  const deviceName = typeof record.deviceName === "string" && record.deviceName.trim() ? record.deviceName.trim().slice(0, 80) : null;

  let userId: string;
  try {
    const db = memberClient(jwt);
    const { data, error: authError } = await db.auth.getUser(jwt);
    if (authError || !data.user) return error(401, "Sign in to register this device for notifications.");
    userId = data.user.id;
  } catch {
    return error(503, formRateUnavailableMessage);
  }

  if (!(await formRateAllowance("mobile_push_register", 20))) {
    return error(429, formRateLimitedMessage);
  }

  try {
    const db = memberClient(jwt);
    // Delete first so a device changing hands (or a re-install) is a clean
    // insert; RLS only removes rows the current member owns. A guest row for
    // this install (registered before sign-in) is released through the guest
    // RPC so the member insert never collides with it.
    await db.rpc("mobile_device_unregister_guest", { p_token: token });
    await db.from("mobile_devices").delete().eq("expo_push_token", token);
    // A release key lets the phone detach this row at sign-out even without a session
    // (mobile_device_release); only its hash is stored.
    const releaseKey = randomBytes(24).toString("base64url");
    const { error: writeError } = await db
      .from("mobile_devices")
      .insert({ user_id: userId, expo_push_token: token, platform, app_version: appVersion, enabled: true, device_name: deviceName, release_key_hash: createHash("sha256").update(releaseKey, "utf8").digest("hex") });
    if (writeError) return error(503, "Could not save the device. Please try again in a minute.");
    return Response.json({ saved: true, releaseKey }, { headers: NO_STORE });
  } catch {
    return error(503, "Could not save the device. Please try again in a minute.");
  }
}

export async function DELETE(request: Request): Promise<Response> {
  const jwt = bearer(request);
  if (!jwt) return error(401, "Sign in to manage this device's notifications.");

  const record = await readJson(request);
  if (!record) return error(400, "Invalid request.");
  const token = typeof record.token === "string" && EXPO_TOKEN.test(record.token) ? record.token : null;
  if (!token) return error(400, "Invalid request.");

  try {
    const db = memberClient(jwt);
    const { error: deleteError } = await db.from("mobile_devices").delete().eq("expo_push_token", token);
    if (deleteError) return error(503, "Could not remove the device. Please try again in a minute.");
    return Response.json({ saved: true }, { headers: NO_STORE });
  } catch {
    return error(503, "Could not remove the device. Please try again in a minute.");
  }
}
