/**
 * Push notifications for the EPE LAWA app.
 *
 * Android channels: alerts are filed under named channels the app creates at
 * startup — "News alerts", "Radio reminders" and "Village Square" — and the
 * website's sender sets `channelId` on every message, so the phone shows
 * "EPE LAWA · News alerts", never a generic fallback channel. (Running inside
 * the Expo Go client always labels alerts "Expo Go"; a real EAS build carries
 * the EPE LAWA name and icon.)
 *
 * Permission-first: this module never prompts by itself — the opt-in modal
 * calls `requestPushRegistration` only after a person presses "Turn on".
 *
 * Registration:
 *  - members: the Expo token goes to the website route with the member's own
 *    bearer JWT (RLS-owned row, Bearer ${session.access_token}), and the
 *    member's notification_preferences push_news / push_radio switches are
 *    saved so the fan-out actually targets them;
 *  - guests: the token is stored through the narrow guest RPC with its own
 *    topic switches — no account needed for news alerts.
 */
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import Constants, { ExecutionEnvironment } from "expo-constants";
import type { Session } from "@supabase/supabase-js";
import { APP_VERSION, EAS_PROJECT_ID, siteUrl } from "../../lib/config";
import { colors } from "../../theme";
import { siteRequest } from "../../lib/http";
import { run, supabase } from "../../lib/supabase";
import { toAppError } from "../../lib/errors";
import { chatOfPush, dismissChatAlerts, isForOpenChat } from "../chat/active-chat";

export type PushTopics = { news: boolean; radio: boolean };
/**
 * Why a registration could not finish:
 *  - "push_not_configured": this build has no Firebase (google-services.json),
 *    so Android cannot issue a push token — fixed by the next build, not a retry;
 *  - "expo_go": the Expo Go client cannot receive remote pushes on Android;
 *  - an AppError kind ("offline", "server", …) for the registration call itself.
 */
export type PushRegistration = { status: "registered"; token: string } | { status: "denied" } | { status: "unavailable"; reason?: string };

const FIREBASE_MISSING = /firebase|fcm|google-services|default firebaseapp|push notifications? (?:are|is) not supported|remote notifications/i;

/** Map a failure from getExpoPushTokenAsync to a reason the UI can explain honestly. */
export function pushFailureReason(error: unknown): string {
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return "expo_go";
  const text = error instanceof Error ? `${error.message} ${(error as { code?: string }).code ?? ""}` : String(error ?? "");
  if (FIREBASE_MISSING.test(text)) return "push_not_configured";
  return toAppError(error).kind;
}

const EXPO_TOKEN = /^ExponentPushToken\[[A-Za-z0-9_-]{8,}\]$/;

/** The words the server uses when it can't (or mustn't) show a chat message. */
export function isPlaceholderBody(body: string | null | undefined): boolean {
  return body === "New message" || body === "Mentioned you";
}

/** Foreground presentation: pushes stay visible while the app is open. */
Notifications.setNotificationHandler({
  // A chat's own alerts stay quiet while that chat is open on screen; everything else shows.
  handleNotification: async (notification) => {
    const data = notification.request.content.data as Record<string, unknown> | undefined;
    const quiet = isForOpenChat(data);
    // Grouped by chat: this alert replaces the chat's earlier ones in the shade.
    const chat = chatOfPush(data);
    // An encrypted chat says only "New message": with the app open, show the real words instead.
    if (chat && !quiet && !data?.readable && isPlaceholderBody(notification.request.content.body)) {
      const text = await import("../chat/push-preview").then((m) => m.readablePushTextSoon(chat)).catch(() => null);
      if (text) {
        const content = notification.request.content;
        const channelId = (content as { channelId?: string }).channelId ?? "chat";
        void Notifications.scheduleNotificationAsync({
          content: { title: content.title ?? "EPE LAWA", body: text, data: { ...(data ?? {}), readable: true }, sound: content.sound ? "default" : undefined },
          trigger: Platform.OS === "android" ? { channelId, seconds: 1, type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL } : null,
        }).catch(() => undefined);
        return { shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false };
      }
    }
    if (chat && !quiet) void dismissChatAlerts(chat, notification.request.identifier);
    return {
      shouldShowBanner: !quiet,
      shouldShowList: !quiet,
      shouldPlaySound: !quiet,
      shouldSetBadge: false,
    };
  },
});

/** Channel id used by expo-audio's media controls service (AudioControlsService.CHANNEL_ID). */
export const AUDIO_CONTROLS_CHANNEL = "expo_audio_channel";

let channelsReady: Promise<void> | null = null;

/** Create the named Android channels once (creating a channel never prompts). */
export function ensureChannels(): Promise<void> {
  if (Platform.OS !== "android") return Promise.resolve();
  if (!channelsReady) {
    channelsReady = Promise.all([
      Notifications.setNotificationChannelAsync("news", {
        name: "News alerts",
        description: "Breaking and important stories from EPE LAWA",
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 200, 120, 200],
        lightColor: colors.cobalt,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        showBadge: true,
      }),
      Notifications.setNotificationChannelAsync("radio", {
        name: "Radio reminders",
        description: "When your programmes go on air",
        importance: Notifications.AndroidImportance.DEFAULT,
        lightColor: colors.cobalt,
      }),
      Notifications.setNotificationChannelAsync("listings", {
        name: "Your listings",
        description: "Status changes, reminders and renewals for your business listings",
        importance: Notifications.AndroidImportance.HIGH,
        lightColor: colors.cobalt,
        showBadge: true,
      }),
      Notifications.setNotificationChannelAsync("support", {
        name: "Help & Support",
        description: "Replies and status changes on your support tickets",
        importance: Notifications.AndroidImportance.HIGH,
        lightColor: colors.cobalt,
        showBadge: true,
      }),
      Notifications.setNotificationChannelAsync("journey", {
        name: "Journeys",
        description: "Arrival alerts while Map AI guides a journey",
        importance: Notifications.AndroidImportance.HIGH,
        lightColor: colors.cobalt,
        showBadge: false,
      }),
      Notifications.setNotificationChannelAsync("admin", {
        name: "Admin alerts",
        description: "Team alerts for staff accounts: new listings, tickets and reports",
        importance: Notifications.AndroidImportance.HIGH,
        lightColor: colors.cobalt,
        showBadge: true,
      }),
      Notifications.setNotificationChannelAsync("admin_urgent", {
        name: "Urgent admin alerts",
        description: "Urgent team alerts; they ring and repeat until opened",
        importance: Notifications.AndroidImportance.MAX,
        sound: "default",
        vibrationPattern: [0, 400, 200, 400, 200, 400],
        bypassDnd: false,
        lightColor: colors.danger,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        showBadge: true,
      }),
      Notifications.setNotificationChannelAsync("community", {
        name: "Community",
        description: "New followers, warnings and other account activity",
        importance: Notifications.AndroidImportance.DEFAULT,
        lightColor: colors.cobalt,
      }),
      // Square chats: one channel per tone a member can pick for a chat.
      Notifications.setNotificationChannelAsync("chat", {
        name: "Chats",
        description: "Messages in your chats and groups",
        importance: Notifications.AndroidImportance.HIGH,
        sound: "default",
        vibrationPattern: [0, 180, 100, 180],
        lightColor: colors.cobalt,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
        showBadge: true,
      }),
      Notifications.setNotificationChannelAsync("chat_soft", {
        name: "Chats (soft)",
        description: "Chats set to a soft tone: sound, no vibration",
        importance: Notifications.AndroidImportance.DEFAULT,
        sound: "default",
        enableVibrate: false,
        lightColor: colors.cobalt,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
        showBadge: true,
      }),
      Notifications.setNotificationChannelAsync("chat_bright", {
        name: "Chats (loud)",
        description: "Chats set to loud: heads-up alert with a long vibration",
        importance: Notifications.AndroidImportance.MAX,
        sound: "default",
        vibrationPattern: [0, 350, 150, 350, 150, 350],
        lightColor: colors.cobalt,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
        showBadge: true,
      }),
      Notifications.setNotificationChannelAsync("chat_silent", {
        name: "Chats (silent)",
        description: "Chats set to silent: shown quietly in the list",
        importance: Notifications.AndroidImportance.LOW,
        sound: null,
        enableVibrate: false,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
        showBadge: true,
      }),
      // The radio's lock-screen player (expo-audio) files its controls under
      // this channel id and, if the channel is missing, creates it named after
      // the raw id ("expo_audio_channel"), which is what App info showed.
      // Creating it first (or renaming it on phones that already have it)
      // gives it a proper EPE LAWA name. Silent, no badge.
      Notifications.setNotificationChannelAsync(AUDIO_CONTROLS_CHANNEL, {
        name: "Radio player",
        description: "Play and pause controls while EPE LAWA Radio is playing",
        importance: Notifications.AndroidImportance.LOW,
        sound: null,
        enableVibrate: false,
        showBadge: false,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      }),
    ])
      .then(() => undefined)
      .catch(() => {
        channelsReady = null;
      });
  }
  return channelsReady ?? Promise.resolve();
}

/** Action id of the "Reply" button on chat notifications. */
export const CHAT_REPLY_ACTION = "chat_reply_text";
let categoriesReady: Promise<void> | null = null;

/** Notification categories (both platforms): chats get a Reply action that types straight from the alert. */
export function ensureCategories(): Promise<void> {
  if (Platform.OS === "web") return Promise.resolve();
  if (!categoriesReady) {
    categoriesReady = Notifications.setNotificationCategoryAsync("chat_reply", [
      {
        identifier: CHAT_REPLY_ACTION,
        buttonTitle: "Reply",
        textInput: { submitButtonTitle: "Send", placeholder: "Message" },
        options: { opensAppToForeground: false },
      },
      { identifier: "chat_mark_read", buttonTitle: "Mark as read", options: { opensAppToForeground: false } },
    ])
      .then(() => undefined)
      .catch(() => {
        categoriesReady = null;
      });
  }
  return categoriesReady ?? Promise.resolve();
}

/** Current permission state without prompting. */
export async function pushPermission(): Promise<Notifications.NotificationPermissionsStatus> {
  return Notifications.getPermissionsAsync();
}

/** Thrown when Android could not issue a push token; carries the classified reason. */
export class PushTokenError extends Error {
  constructor(readonly reason: string) {
    super(`push_token:${reason}`);
    this.name = "PushTokenError";
  }
}

/** Read the Expo push token, or null when this install cannot have one. */
export async function expoPushToken(): Promise<string | null> {
  let token: Notifications.ExpoPushToken;
  try {
    token = await Notifications.getExpoPushTokenAsync(EAS_PROJECT_ID ? { projectId: EAS_PROJECT_ID } : undefined);
  } catch (error) {
    throw new PushTokenError(pushFailureReason(error));
  }
  return EXPO_TOKEN.test(token.data) ? token.data : null;
}

/** "Samsung SM-A155F" — shown in Active devices so members can tell their phones apart. */
export function deviceName(): string {
  const c = (Platform.constants ?? {}) as { Brand?: string; Model?: string; Manufacturer?: string; systemName?: string };
  const brand = (c.Brand || c.Manufacturer || "").trim();
  const model = (c.Model || "").trim();
  const label = [brand && !model.toLowerCase().startsWith(brand.toLowerCase()) ? brand.charAt(0).toUpperCase() + brand.slice(1) : "", model].filter(Boolean).join(" ");
  return (label || (Platform.OS === "ios" ? "iPhone" : "Android phone")).slice(0, 80);
}

const bearer = (session: Session) => `Bearer ${session.access_token}`;

/*
 * Release keys: the website returns one with every member registration. The phone
 * keeps { token, key } for the signed-in member so sign-out can detach the row
 * without fetching the Expo token again (slow on Android) and, if the phone is
 * offline, later without any session (mobile_device_release). Kept in the keystore.
 */
const RELEASE_KEY = "epelawa.push-release.v1";
const PENDING_KEY = "epelawa.push-release-pending.v1";
type Release = { userId: string; token: string; key: string };

async function readSecure<T>(name: string, fallback: T): Promise<T> {
  try {
    const raw = await SecureStore.getItemAsync(name);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

async function writeSecure(name: string, value: unknown): Promise<void> {
  try {
    if (value === null) await SecureStore.deleteItemAsync(name);
    else await SecureStore.setItemAsync(name, JSON.stringify(value));
  } catch {
    // Best effort: the JWT path still runs at sign-out.
  }
}

async function releaseWithKey(release: Pick<Release, "token" | "key">): Promise<boolean> {
  try {
    const { data, error } = await supabase().rpc("mobile_device_release", { p_token: release.token, p_key: release.key });
    // false = already gone (or re-registered by someone else): nothing left to do.
    return !error && (data === true || data === false);
  } catch {
    return false;
  }
}

/** Retry releases that could not reach the server at sign-out (startup, back online, before guest registration). */
export async function flushPendingReleases(): Promise<void> {
  const pending = await readSecure<Array<Pick<Release, "token" | "key">>>(PENDING_KEY, []);
  if (!pending.length) return;
  const left: Array<Pick<Release, "token" | "key">> = [];
  for (const item of pending.slice(-10)) {
    if (!(await releaseWithKey(item))) left.push(item);
  }
  await writeSecure(PENDING_KEY, left.length ? left : null);
}

/** Member device row through the website route (owner-only under RLS). */
async function registerMemberDevice(session: Session, token: string): Promise<void> {
  const { ok, data } = await siteRequest<{ saved?: boolean; error?: string; releaseKey?: string }>("/api/mobile/push/register", {
    method: "POST",
    authorization: bearer(session),
    body: { token, platform: Platform.OS === "ios" ? "ios" : "android", appVersion: APP_VERSION, deviceName: deviceName() },
    retries: 2,
    source: "push_register",
  });
  if (!ok || data?.saved !== true) throw toAppError(new Error(data?.error ?? "push_register_failed"), "push_register");
  if (typeof data.releaseKey === "string") await writeSecure(RELEASE_KEY, { userId: session.user.id, token, key: data.releaseKey } satisfies Release);
}

/** The fan-out targets members through notification_preferences, so save the topics there too. */
async function saveMemberTopics(session: Session, topics: PushTopics): Promise<void> {
  await run(
    "push_preferences",
    supabase()
      .from("notification_preferences")
      .upsert({ user_id: session.user.id, push_news: topics.news, push_radio: topics.radio }, { onConflict: "user_id" }),
  );
}

async function registerGuestDevice(token: string, topics: PushTopics): Promise<void> {
  const saved = await run<boolean>(
    "push_register_guest",
    supabase().rpc("mobile_device_register_guest", {
      p_token: token,
      p_platform: Platform.OS === "ios" ? "ios" : "android",
      p_app_version: APP_VERSION,
      p_news: topics.news,
      p_radio: topics.radio,
    }),
  );
  if (saved !== true) throw toAppError(new Error("guest_register_rejected"), "push_register_guest");
}

/** Register this install for the chosen topics as a member or as a guest. */
export async function registerDevice(session: Session | null, topics: PushTopics): Promise<string | null> {
  await ensureChannels();
  const token = await expoPushToken();
  if (!token) return null;
  if (session) {
    await registerMemberDevice(session, token);
    await saveMemberTopics(session, topics);
  } else {
    // A previous member's row must be gone first, or the guest row cannot take this token.
    await flushPendingReleases();
    await registerGuestDevice(token, topics);
  }
  return token;
}

/**
 * Ask Android for permission, then register this device. Only ever called
 * from an explicit control (the opt-in modal or Account settings).
 */
export async function requestPushRegistration(session: Session | null, topics: PushTopics = { news: true, radio: false }): Promise<PushRegistration> {
  await ensureChannels();
  const settings = await Notifications.requestPermissionsAsync();
  if (!settings.granted) return { status: "denied" };
  try {
    const token = await registerDevice(session, topics);
    return token ? { status: "registered", token } : { status: "unavailable" };
  } catch (error) {
    return { status: "unavailable", reason: error instanceof PushTokenError ? error.reason : toAppError(error).kind };
  }
}

/** Friendly copy for each failure reason (opt-in modal and Account). */
export function pushFailureMessage(reason?: string): string {
  switch (reason) {
    case "push_not_configured":
      return "Alerts aren't switched on in this version of the app yet. They'll start working after the next app update — nothing to do on your phone.";
    case "expo_go":
      return "Push alerts need the installed EPE LAWA app; the Expo Go preview can't receive them.";
    case "offline":
    case "timeout":
      return "You're offline. Connect to the internet and try again.";
    case "rate_limited":
      return "Too many tries from this network. Please wait a little and try again.";
    case "maintenance":
      return "EPE LAWA is briefly under maintenance. Please try again in a few minutes.";
    default:
      return "Notifications couldn't be set up on this device right now. Please try again shortly.";
  }
}

/** A local test alert (no server involved) to confirm the phone shows EPE LAWA notifications. */
export async function sendTestNotification(): Promise<boolean> {
  try {
    await ensureChannels();
    const permission = await pushPermission();
    if (!permission.granted) return false;
    await Notifications.scheduleNotificationAsync({
      content: { title: "EPE LAWA", body: "Notifications are working on this phone. You'll hear from us when it matters.", data: { url: "/(tabs)/home" } },
      trigger: Platform.OS === "android" ? { channelId: "news", seconds: 1, type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL } : null,
    });
    return true;
  } catch {
    return false;
  }
}

/** Register without prompting — used when notifications were already granted. */
export async function registerIfPermitted(session: Session | null, topics: PushTopics): Promise<boolean> {
  try {
    const permission = await pushPermission();
    if (!permission.granted) return false;
    return Boolean(await registerDevice(session, topics));
  } catch {
    return false;
  }
}

/** Remove this device (settings toggle). Never blocks on a failed call. */
export async function disablePushDevice(session: Session | null): Promise<void> {
  try {
    const token = await expoPushToken();
    if (!token) return;
    if (session) {
      await siteRequest("/api/mobile/push/register", { method: "DELETE", authorization: bearer(session), body: { token }, source: "push_unregister" });
      await saveMemberTopics(session, { news: false, radio: false }).catch(() => undefined);
    } else {
      await run("push_unregister_guest", supabase().rpc("mobile_device_unregister_guest", { p_token: token }));
    }
  } catch {
    // The token dies with the install; never block the person on this.
  }
}

/**
 * Signing out: detach this phone from the member's account so their personal
 * alerts (replies, messages) stop arriving here. The member's topic switches are
 * left alone (they belong to the account and its other phones); the app then
 * re-registers the phone as a guest when alerts are still allowed. Bounded to a
 * few seconds and never throws, so sign-out is never held up offline.
 */
export async function releaseMemberDevice(session: Session | null): Promise<void> {
  if (!session) return;
  const saved = await readSecure<Release | null>(RELEASE_KEY, null);
  const known = saved && saved.userId === session.user.id ? saved : null;
  await writeSecure(RELEASE_KEY, null);
  // Released even when notifications were switched off later (the row may still exist).
  // On timeout the request is aborted, so a late cleanup can't remove a fresh sign-in's row.
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let released = false;
  const work = (async () => {
    // The token this phone registered: no Expo round trip needed (slow on Android).
    const token = known?.token ?? (await expoPushToken());
    if (!token || abort.signal.aborted) return;
    const response = await siteRequest("/api/mobile/push/register", { method: "DELETE", authorization: bearer(session), body: { token }, source: "push_release", timeoutMs: 4000, signal: abort.signal });
    released = response.ok;
  })().catch(() => undefined);
  await Promise.race([work, new Promise<void>((resolve) => (timer = setTimeout(resolve, 4000)))]);
  if (timer) clearTimeout(timer);
  abort.abort();
  if (released || !known) return;
  // Offline or slow: detach with the release key now, or keep it and retry later.
  if (!(await releaseWithKey(known))) {
    const pending = await readSecure<Array<Pick<Release, "token" | "key">>>(PENDING_KEY, []);
    await writeSecure(PENDING_KEY, [...pending, { token: known.token, key: known.key }].slice(-10));
  }
}

/** For diagnostics in Account: where registrations are sent. */
export const PUSH_ENDPOINT = `${siteUrl()}/api/mobile/push/register`;
