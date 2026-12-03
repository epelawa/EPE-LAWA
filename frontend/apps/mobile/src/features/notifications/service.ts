/**
 * Push device registration (docs/mobile/STAGE-2-IMPLEMENTATION-PLAN.md §5/§6).
 *
 * Permission-first: nothing is requested from this module alone — a call only
 * reads the current permission state. A prompt is always the result of a
 * person pressing a button (the settings screen). Registration itself posts the
 * Expo push token to the website's authenticated route; the row is stored
 * through the member's own session, so RLS keeps every device owner-only.
 *
 * Delivery is dormant until the owner provisions FCM credentials for the EAS
 * project; registering a token never sends anything by itself.
 */

import * as Notifications from "expo-notifications";
import type { Session } from "@supabase/supabase-js";
import { siteUrl } from "../map-ai/client";

export type PushRegistration =
  | { status: "registered"; token: string }
  | { status: "denied" }
  | { status: "unavailable" };

const EXPO_TOKEN = /^ExponentPushToken\[[A-Za-z0-9_-]{8,}\]$/;

/** Foreground presentation: pushes stay visible while the app is open. */
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/** Current permission state without prompting. */
export async function pushPermission(): Promise<Notifications.NotificationPermissionsStatus> {
  return Notifications.getPermissionsAsync();
}

/** Read the Expo push token, or null when this install cannot have one. */
export async function expoPushToken(): Promise<string | null> {
  const projectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
  const token = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
  return EXPO_TOKEN.test(token.data) ? token.data : null;
}

async function postDevice(session: Session, token: string): Promise<boolean> {
  try {
    const response = await fetch(`${siteUrl()}/api/mobile/push/register`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ token, platform: "android", appVersion: "0.1.0" }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Ask the person to allow notifications, then register this device against the
 * signed-in account. Only ever called from an explicit control (settings).
 */
export async function requestPushRegistration(session: Session): Promise<PushRegistration> {
  const settings = await Notifications.requestPermissionsAsync();
  if (!settings.granted) return { status: "denied" };
  try {
    const token = await expoPushToken();
    if (!token) return { status: "unavailable" };
    const saved = await postDevice(session, token);
    return saved ? { status: "registered", token } : { status: "unavailable" };
  } catch {
    return { status: "unavailable" };
  }
}

/** Register without prompting — used when notifications were already granted. */
export async function registerIfPermitted(session: Session): Promise<boolean> {
  try {
    const permission = await pushPermission();
    if (!permission.granted) return false;
    const token = await expoPushToken();
    if (!token) return false;
    return postDevice(session, token);
  } catch {
    return false;
  }
}

/** Remove this device from the account (sign-out, or the settings toggle). */
export async function disablePushDevice(session: Session | null, token: string | null): Promise<void> {
  if (!session || !token) return;
  try {
    await fetch(`${siteUrl()}/api/mobile/push/register`, {
      method: "DELETE",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ token }),
    });
  } catch {
    // The device row remains, but the token dies with the session on the next
    // sign-out sweep; never block sign-out on a failed call.
  }
}
