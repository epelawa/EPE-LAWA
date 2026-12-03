import { useEffect } from "react";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { useAuth } from "../stores/auth";
import { resolveDeepLink } from "../lib/deep-links";
import { registerIfPermitted } from "../features/notifications/service";

/**
 * Keeps the signed-in account's device list honest without ever prompting:
 * a token is registered only when notifications were already granted (the
 * settings screen is the only place a prompt is raised), and a device that
 * changes hands is refreshed by the route's delete-then-insert on the next
 * registration. Notification taps route through the deep-link allowlist — a
 * push can open news, a thread, a business, the radio or Map AI, never an
 * arbitrary in-app route.
 */
export function usePushRegistration(): void {
  const session = useAuth((s) => s.session);

  useEffect(() => {
    if (!session) return;
    registerIfPermitted(session).catch(() => undefined);
  }, [session]);

  useEffect(() => {
    const open = (raw: string | null | undefined) => {
      const route = resolveDeepLink(raw);
      if (route) router.navigate(route as never);
    };
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const url = response.notification.request.content.data?.url;
      open(typeof url === "string" ? url : null);
    });
    return () => subscription.remove();
  }, []);
}
