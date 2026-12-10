import "server-only";

/**
 * Expo push sender for the mobile app's registered devices (mobile_devices).
 *
 * The Android app registers an Expo push token through /api/mobile/push/register;
 * this module delivers fan-out messages to those tokens through Expo's hosted
 * push API — the same dispatch pipeline the website's browser devices use
 * (lib/push-fanout.ts), so a published story notifies every surface exactly once.
 *
 * Delivery is one hop from Expo to the device gateway; the final leg to an
 * installed Android build needs the owner's FCM credentials in the EAS project,
 * which is a dashboard setting — no code here changes when it is added.
 */

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const EXPO_RECEIPTS_URL = "https://exp.host/--/api/v2/push/getReceipts";
const TOKEN = /^ExponentPushToken\[[A-Za-z0-9_-]{8,}\]$/;
const MAX_BATCH = 100;

/**
 * `channelId` must match a channel the Android app creates at startup
 * ("news", "radio", "community"); without it Android files the alert under a
 * generic fallback channel instead of "News alerts".
 */
export type ExpoPushPayload = {
  title: string; body: string; url?: string; channelId?: ExpoChannel; image?: string;
  /** Notification category registered by the app (e.g. "chat_reply" adds a Reply action). */
  categoryId?: string;
  /** Groups a conversation's alerts together on the phone; sent in data. */
  thread?: string;
};
/** Android channels the app creates (src/features/notifications/service.ts ensureChannels). */
export type ExpoChannel =
  | "news" | "radio" | "community" | "listings" | "support" | "admin" | "admin_urgent"
  | "chat" | "chat_soft" | "chat_bright" | "chat_silent";
export const EXPO_CHANNELS: readonly ExpoChannel[] = [
  "news", "radio", "community", "listings", "support", "admin", "admin_urgent", "chat", "chat_soft", "chat_bright", "chat_silent",
];
export function isExpoChannel(value: unknown): value is ExpoChannel {
  return typeof value === "string" && (EXPO_CHANNELS as readonly string[]).includes(value);
}
const CATEGORY = /^[a-z_]{1,24}$/;

/** Large picture for the notification: absolute https URLs only. */
function pushImage(image: string | undefined): string | undefined {
  if (!image) return undefined;
  try {
    const url = new URL(image);
    return url.protocol === "https:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

export type ExpoDeliveryState = "sent" | "failed" | "gone";

export function isExpoPushToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN.test(value);
}

type MessageResponse = {
  data?: { id?: string; error?: string }[];
  errors?: { code?: string; details?: Record<string, unknown> }[];
};

/**
 * Expo refuses a request whose tokens belong to more than one Expo project
 * (PUSH_TOO_MANY_EXPERIENCE_IDS) and names which tokens belong to which. That
 * happens while phones on an older build still hold tokens from the previous
 * project, so the batch is split per project and each part is sent alone.
 */
export function splitByExperience(body: MessageResponse | null, batch: string[]): string[][] | null {
  const error = body?.errors?.find((e) => e?.code === "PUSH_TOO_MANY_EXPERIENCE_IDS");
  if (!error?.details || typeof error.details !== "object") return null;
  const wanted = new Set(batch);
  const seen = new Set<string>();
  const groups: string[][] = [];
  for (const value of Object.values(error.details)) {
    if (!Array.isArray(value)) continue;
    const group = value.filter((token): token is string => typeof token === "string" && wanted.has(token) && !seen.has(token));
    group.forEach((token) => seen.add(token));
    if (group.length) groups.push(group);
  }
  const rest = batch.filter((token) => !seen.has(token));
  if (rest.length) groups.push(rest);
  return groups.length > 1 ? groups : null;
}
type ReceiptResponse = { data?: Record<string, { status?: string; details?: { error?: string } }> };

/**
 * Send to a batch of tokens and report per-token state. "gone" means the
 * device uninstalled the app or revoked the token (receipt
 * DeviceNotRegistered) — the caller retires the row. A ticket that cannot be
 * checked counts as sent: Expo accepted the message for delivery.
 */
export async function expoPushDeliver(tokens: string[], payload: ExpoPushPayload): Promise<Map<string, ExpoDeliveryState>> {
  const states = new Map<string, ExpoDeliveryState>();
  const queue: { batch: string[]; split: boolean }[] = [];
  for (let start = 0; start < tokens.length; start += MAX_BATCH) queue.push({ batch: tokens.slice(start, start + MAX_BATCH), split: false });
  for (let next = queue.shift(); next; next = queue.shift()) {
    const { batch } = next;
    const ticketToToken = new Map<string, string>();
    const image = pushImage(payload.image);
    const thread = payload.thread && payload.thread.length <= 64 ? payload.thread : undefined;
    const category = payload.categoryId && CATEGORY.test(payload.categoryId) ? payload.categoryId : undefined;
    const silent = payload.channelId === "chat_silent";
    const data = { ...(payload.url ? { url: payload.url } : {}), ...(image ? { image } : {}), ...(thread ? { thread } : {}) };
    try {
      const response = await fetch(EXPO_PUSH_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          batch.map((to) => ({
            to,
            title: payload.title,
            body: payload.body,
            ...(silent ? {} : { sound: "default" }),
            priority: "high",
            channelId: payload.channelId ?? "news",
            ...(category ? { categoryId: category } : {}),
            ...(Object.keys(data).length ? { data } : {}),
            // Android shows it as the expanded big picture; iOS needs a service extension.
            ...(image ? { richContent: { image } } : {}),
          })),
        ),
      });
      const body = (await response.json().catch(() => null)) as MessageResponse | null;
      if (!response.ok || body?.errors?.length) {
        const groups = next.split ? null : splitByExperience(body, batch);
        if (groups) {
          for (const group of groups) queue.push({ batch: group, split: true });
          continue;
        }
        for (const token of batch) states.set(token, "failed");
        continue;
      }
      const entries = body?.data ?? [];
      batch.forEach((token, index) => {
        const entry = entries[index];
        if (entry?.error === "DeviceNotRegistered") {
          states.set(token, "gone");
          return;
        }
        if (entry?.id) ticketToToken.set(entry.id, token);
        states.set(token, "sent");
      });
      if (ticketToToken.size) await retireGoneTokens(ticketToToken, states);
    } catch {
      for (const token of batch) if (!states.has(token)) states.set(token, "failed");
    }
  }
  return states;
}

/** Best-effort receipt check; a device that revoked its token is reported gone. */
async function retireGoneTokens(ticketToToken: Map<string, string>, states: Map<string, ExpoDeliveryState>): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 3_000));
  try {
    const response = await fetch(EXPO_RECEIPTS_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ids: [...ticketToToken.keys()] }),
    });
    if (!response.ok) return;
    const body = (await response.json().catch(() => null)) as ReceiptResponse | null;
    if (!body?.data) return;
    for (const [ticket, receipt] of Object.entries(body.data)) {
      const token = ticketToToken.get(ticket);
      if (token && receipt?.status === "error" && receipt.details?.error === "DeviceNotRegistered") {
        states.set(token, "gone");
      }
    }
  } catch {
    // Receipts are an optimization, never a delivery failure.
  }
}
