/**
 * Live unread counts for the bell, the Me button and the Admin entry, and the
 * app-icon badge. The database nudges "chat-user:<me>" (event "notifications")
 * whenever a notification arrives or is read, so counts change at once; a light
 * timer and coming back to the app resync as a fallback.
 */
import { useEffect } from "react";
import * as Notifications from "expo-notifications";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../stores/auth";
import { useChatTopic } from "../chat/live";
import { fetchUnreadCount, fetchUnreadAdminCount } from "./inbox";
import { pushActive, useNotificationStore } from "./store";

export const unreadKey = (userId: string | undefined) => ["notifications-unread", userId ?? "guest"] as const;
export const unreadAdminKey = (userId: string | undefined) => ["notifications-unread-admin", userId ?? "guest"] as const;

/** Keeps the counts live; mount once (root layout). Also sets the app-icon badge. */
export function useUnreadSync(): void {
  const userId = useAuth((s) => s.session?.user.id);
  const client = useQueryClient();
  const count = useUnreadCount();
  const active = useNotificationStore((s) => pushActive(s));
  useChatTopic(userId ? `chat-user:${userId}` : null, ["notifications"], () => {
    void client.invalidateQueries({ queryKey: unreadKey(userId) });
    void client.invalidateQueries({ queryKey: unreadAdminKey(userId) });
    void client.invalidateQueries({ queryKey: ["notifications", userId] });
  }, 120_000);
  useEffect(() => {
    // App icon badge (Android launchers that support it, and iOS) mirrors the unread count.
    void Notifications.setBadgeCountAsync(active ? count : 0).catch(() => undefined);
  }, [active, count]);
}

/** Unread notifications for the signed-in member (0 for guests). */
export function useUnreadCount(): number {
  const userId = useAuth((s) => s.session?.user.id);
  const query = useQuery({ queryKey: unreadKey(userId), queryFn: fetchUnreadCount, enabled: Boolean(userId), staleTime: 30_000 });
  return userId ? query.data ?? 0 : 0;
}

/** Unread admin alerts (staff only; 0 for everyone else, whose inbox never holds them). */
export function useUnreadAdminCount(enabled = true): number {
  const userId = useAuth((s) => s.session?.user.id);
  const query = useQuery({ queryKey: unreadAdminKey(userId), queryFn: fetchUnreadAdminCount, enabled: Boolean(userId) && enabled, staleTime: 30_000 });
  return userId && enabled ? query.data ?? 0 : 0;
}
