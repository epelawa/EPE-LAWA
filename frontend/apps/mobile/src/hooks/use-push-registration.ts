import { useEffect, useRef } from "react";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { useAuth } from "../stores/auth";
import { resolveDeepLink } from "../lib/deep-links";
import { ensureChannels, registerIfPermitted } from "../features/notifications/service";
import { useNotificationStore } from "../features/notifications/store";

/**
 * Keeps this install's push registration honest without ever prompting:
 * channels are created at startup; a token is (re)registered only when
 * notifications were already granted — as a guest, or against the account
 * after sign-in. The opt-in modal is the only place a prompt is raised.
 * Notification taps route through the deep-link allowlist (resolveDeepLink),
 * never an arbitrary in-app route.
 */
export function usePushRegistration(): void {
  const session = useAuth((s) => s.session);
  const loaded = useNotificationStore((s) => s.loaded);
  const enabled = useNotificationStore((s) => s.enabled);
  const topics = useNotificationStore((s) => s.topics);
  const handledInitial = useRef(false);

  useEffect(() => {
    void ensureChannels();
    void useNotificationStore.getState().load();
  }, []);

  useEffect(() => {
    if (!loaded || !enabled) return;
    registerIfPermitted(session, topics).catch(() => undefined);
  }, [loaded, enabled, session?.user.id, topics.news, topics.radio]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const open = (raw: unknown) => {
      const route = resolveDeepLink(typeof raw === "string" ? raw : null);
      if (route) router.push(route as never);
    };
    // Cold start from a tapped notification.
    if (!handledInitial.current) {
      handledInitial.current = true;
      Notifications.getLastNotificationResponseAsync()
        .then((response) => {
          if (response) open(response.notification.request.content.data?.url);
        })
        .catch(() => undefined);
    }
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      open(response.notification.request.content.data?.url);
    });
    return () => subscription.remove();
  }, []);
}
