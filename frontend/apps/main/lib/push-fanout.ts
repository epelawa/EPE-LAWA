import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { openPushValue } from "./push-crypto";
import { webPushDeliver, type WebPushPayload } from "./web-push-send";
import { fcmDeliver, fcmSenderReady } from "./fcm-send";
import { expoPushDeliver, isExpoPushToken, type ExpoChannel } from "./expo-push-send";
import { siteUrl } from "./site";

/**
 * Delivers one notification to every device that opted into the topic:
 * guest and member devices in web_push_devices (encrypted at rest) plus the
 * legacy member-only push_subscriptions rows. Endpoints are de-duplicated, so a
 * member who re-subscribed on the new table is never notified twice. Devices
 * the push service reports as gone (404/410), or rows that no longer decrypt,
 * are removed.
 *
 * When Firebase Cloud Messaging is configured (lib/fcm-send.ts) a device that
 * registered an FCM token is sent through FCM; if FCM refuses it, the token is
 * forgotten and the same device is reached through standard Web Push instead.
 * Each device gets exactly one copy.
 */

export type PushTopic = "news" | "radio";
export type FanoutResult = {
  sent: number;
  gone: number;
  failed: number;
  /** Devices not tried because the caller's deadline passed (member pushes only). */
  deferred?: number;
  /** A device list could not be read, so some devices were not tried (member pushes only). */
  lookupFailed?: boolean;
};

const MAX_DEVICES = 2000;
const CONCURRENCY = 16;

type Target = { endpoint: string; p256dh: string; auth: string; fcmToken?: string | null; retire: () => PromiseLike<unknown>; forgetFcm?: () => PromiseLike<unknown> };

export async function fanoutPush(db: SupabaseClient, topic: PushTopic, payload: WebPushPayload): Promise<FanoutResult | null> {
  const column = topic === "news" ? "push_news" : "push_radio";
  const targets = new Map<string, Target>();
  let failed = 0;
  let gone = 0;
  const useFcm = fcmSenderReady();

  const devices = await db
    .from("web_push_devices")
    .select(useFcm ? "id,endpoint_enc,p256dh_enc,auth_enc,fcm_token_enc" : "id,endpoint_enc,p256dh_enc,auth_enc")
    .eq(column, true)
    .limit(MAX_DEVICES);
  if (devices.error) return null;
  for (const row of (devices.data ?? []) as unknown as Record<string, unknown>[]) {
    const id = String(row.id);
    const endpoint = openPushValue(String(row.endpoint_enc));
    const p256dh = openPushValue(String(row.p256dh_enc));
    const auth = openPushValue(String(row.auth_enc));
    if (!endpoint || !p256dh || !auth) {
      gone += 1;
      await db.from("web_push_devices").delete().eq("id", id);
      continue;
    }
    const fcmToken = useFcm && typeof row.fcm_token_enc === "string" ? openPushValue(row.fcm_token_enc) : null;
    targets.set(endpoint, {
      endpoint, p256dh, auth, fcmToken,
      retire: () => db.from("web_push_devices").delete().eq("id", id),
      forgetFcm: () => db.from("web_push_devices").update({ fcm_token_enc: null, fcm_token_at: null }).eq("id", id),
    });
  }

  // Legacy member subscriptions (before guest push existed).
  const prefs = await db.from("notification_preferences").select("user_id").eq(column, true).limit(MAX_DEVICES);
  // A failed lookup is not "nobody opted in": report it so the caller retries.
  if (prefs.error) return null;
  const userIds = (prefs.data ?? []).map((row) => String(row.user_id));
  if (userIds.length) {
    const legacy = await db.from("push_subscriptions").select("id,endpoint,p256dh,auth").in("user_id", userIds).limit(MAX_DEVICES);
    for (const row of legacy.error ? [] : legacy.data ?? []) {
      if (typeof row.endpoint !== "string" || typeof row.p256dh !== "string" || typeof row.auth !== "string") continue;
      if (targets.has(row.endpoint)) continue;
      const id = String(row.id);
      targets.set(row.endpoint, { endpoint: row.endpoint, p256dh: row.p256dh, auth: row.auth, retire: () => db.from("push_subscriptions").delete().eq("id", id) });
    }
  }

  // Mobile app devices: Expo push tokens registered through
  // /api/mobile/push/register, topic-gated by the same notification_preferences
  // rows as the web, and only while the device row is enabled.
  const queue = [...targets.values()].slice(0, MAX_DEVICES);
  let sent = 0;

  // Mobile app devices: Expo push tokens registered through
  // /api/mobile/push/register, topic-gated by the same notification_preferences
  // rows as the web, and only while the device row is enabled.
  const mobile = userIds.length
    ? await db
        .from("mobile_devices")
        .select("id,expo_push_token")
        .eq("enabled", true)
        .in("user_id", userIds)
        .limit(MAX_DEVICES)
    : { data: [], error: null };
  if (mobile.error) return null;
  // Guest installs (user_id null) opt in per topic on the device row itself.
  const guests = await db
    .from("mobile_devices")
    .select("id,expo_push_token")
    .eq("enabled", true)
    .is("user_id", null)
    .eq(column, true)
    .limit(MAX_DEVICES);
  if (guests.error) return null;
  const expoTokens: string[] = [];
  const retireExpo = new Map<string, () => PromiseLike<unknown>>();
  for (const row of [...(mobile.data ?? []), ...(guests.data ?? [])] as unknown as Record<string, unknown>[]) {
    const id = String(row.id);
    const token = row.expo_push_token;
    if (!isExpoPushToken(token)) {
      gone += 1;
      await db.from("mobile_devices").delete().eq("id", id);
      continue;
    }
    expoTokens.push(token);
    retireExpo.set(token, () => db.from("mobile_devices").delete().eq("id", id));
  }
  if (expoTokens.length) {
    const outcomes = await expoPushDeliver(expoTokens, { title: payload.title, body: payload.body, url: payload.url, channelId: topic, image: payload.image ? new URL(payload.image, siteUrl).href : undefined }).catch(() => null);
    if (!outcomes) return null;
    for (const [token, state] of outcomes) {
      if (state === "sent") sent += 1;
      else if (state === "gone") {
        gone += 1;
        await retireExpo.get(token)?.();
      } else failed += 1;
    }
  }

  async function worker() {
    for (let next = queue.shift(); next; next = queue.shift()) {
      try {
        if (next.fcmToken) {
          const outcome = await fcmDeliver(next.fcmToken, payload, siteUrl).catch(() => "failed" as const);
          if (outcome === "sent") { sent += 1; continue; }
          // Token dead or FCM unavailable: fall back to standard Web Push for this device.
          if (outcome === "gone") await next.forgetFcm?.();
        }
        const status = await webPushDeliver(next.endpoint, next.p256dh, next.auth, payload);
        if (status >= 200 && status < 300) sent += 1;
        else if (status === 404 || status === 410) { gone += 1; await next.retire(); }
        else failed += 1;
      } catch {
        failed += 1;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
  return { sent, gone, failed };
}

/**
 * Delivers one notification to every device of ONE member: their Expo app
 * installs (mobile_devices), their browsers (web_push_devices with their
 * user_id) and legacy push_subscriptions rows. Used for personal alerts —
 * replies, mentions, follows and direct messages — queued by the database in
 * member_push_queue. The member's topic switches are not consulted here; the
 * database already applied notification_preferences before queuing.
 *
 * Each device list (browsers, legacy browsers, phones) is read on its own: one
 * failing lookup is reported as `lookupFailed` and the other devices are still
 * tried. Returns null only when no list could be read. After `deadline`, no
 * new device is started; the rest are counted as `deferred`.
 */
export async function fanoutPushToMember(
  db: SupabaseClient,
  userId: string,
  payload: WebPushPayload,
  options: { deadline?: number; channelId?: ExpoChannel; adminAlert?: boolean; categoryId?: string; thread?: string } = {},
): Promise<FanoutResult | null> {
  const targets = new Map<string, Target>();
  let failed = 0;
  let gone = 0;
  let sent = 0;
  let deferred = 0;
  let lookups = 0;
  let lookupFailed = false;
  const late = () => options.deadline !== undefined && Date.now() >= options.deadline;
  const useFcm = fcmSenderReady();

  const devices = await db
    .from("web_push_devices")
    .select(useFcm ? "id,endpoint_enc,p256dh_enc,auth_enc,fcm_token_enc" : "id,endpoint_enc,p256dh_enc,auth_enc")
    .eq("user_id", userId)
    .limit(20);
  if (devices.error) lookupFailed = true;
  else lookups += 1;
  for (const row of (devices.error ? [] : devices.data ?? []) as unknown as Record<string, unknown>[]) {
    const id = String(row.id);
    const endpoint = openPushValue(String(row.endpoint_enc));
    const p256dh = openPushValue(String(row.p256dh_enc));
    const auth = openPushValue(String(row.auth_enc));
    if (!endpoint || !p256dh || !auth) {
      gone += 1;
      await db.from("web_push_devices").delete().eq("id", id);
      continue;
    }
    const fcmToken = useFcm && typeof row.fcm_token_enc === "string" ? openPushValue(row.fcm_token_enc) : null;
    targets.set(endpoint, {
      endpoint, p256dh, auth, fcmToken,
      retire: () => db.from("web_push_devices").delete().eq("id", id),
      forgetFcm: () => db.from("web_push_devices").update({ fcm_token_enc: null, fcm_token_at: null }).eq("id", id),
    });
  }
  const legacy = await db.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("user_id", userId).limit(20);
  if (legacy.error) lookupFailed = true;
  else lookups += 1;
  for (const row of legacy.error ? [] : legacy.data ?? []) {
    if (typeof row.endpoint !== "string" || typeof row.p256dh !== "string" || typeof row.auth !== "string") continue;
    if (targets.has(row.endpoint)) continue;
    const id = String(row.id);
    targets.set(row.endpoint, { endpoint: row.endpoint, p256dh: row.p256dh, auth: row.auth, retire: () => db.from("push_subscriptions").delete().eq("id", id) });
  }

  // Admin alerts skip phones where the admin chose "not on this device".
  let mobileQuery = db.from("mobile_devices").select("id,expo_push_token").eq("enabled", true).eq("user_id", userId);
  if (options.adminAlert) mobileQuery = mobileQuery.eq("admin_alerts", true);
  const mobile = await mobileQuery.limit(20);
  if (mobile.error) lookupFailed = true;
  else lookups += 1;
  if (!lookups) return null;
  const expoTokens: string[] = [];
  const retireExpo = new Map<string, () => PromiseLike<unknown>>();
  for (const row of (mobile.error ? [] : mobile.data ?? []) as unknown as Record<string, unknown>[]) {
    const id = String(row.id);
    const token = row.expo_push_token;
    if (!isExpoPushToken(token)) {
      gone += 1;
      await db.from("mobile_devices").delete().eq("id", id);
      continue;
    }
    expoTokens.push(token);
    retireExpo.set(token, () => db.from("mobile_devices").delete().eq("id", id));
  }
  if (expoTokens.length && late()) deferred += expoTokens.length;
  else if (expoTokens.length) {
    const outcomes = await expoPushDeliver(expoTokens, {
      title: payload.title, body: payload.body, url: payload.url, channelId: options.channelId ?? "community", categoryId: options.categoryId, thread: options.thread,
    }).catch(() => null);
    if (outcomes) {
      for (const [token, state] of outcomes) {
        if (state === "sent") sent += 1;
        else if (state === "gone") { gone += 1; await retireExpo.get(token)?.(); }
        else failed += 1;
      }
    } else failed += expoTokens.length;
  }

  for (const next of targets.values()) {
    if (late()) { deferred += 1; continue; }
    try {
      if (next.fcmToken) {
        const outcome = await fcmDeliver(next.fcmToken, payload, siteUrl).catch(() => "failed" as const);
        if (outcome === "sent") { sent += 1; continue; }
        if (outcome === "gone") await next.forgetFcm?.();
      }
      const status = await webPushDeliver(next.endpoint, next.p256dh, next.auth, payload);
      if (status >= 200 && status < 300) sent += 1;
      else if (status === 404 || status === 410) { gone += 1; await next.retire(); }
      else failed += 1;
    } catch {
      failed += 1;
    }
  }
  return { sent, gone, failed, deferred, lookupFailed };
}
