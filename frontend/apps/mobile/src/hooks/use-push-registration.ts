import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import * as Notifications from "expo-notifications";
import { navigateWhenReady } from "../lib/pending-navigation";
import { useAuth } from "../stores/auth";
import { resolveDeepLink } from "../lib/deep-links";
import { CHAT_REPLY_ACTION, ensureCategories, ensureChannels, flushPendingReleases, registerIfPermitted } from "../features/notifications/service";
import { handleChatAction } from "../features/chat/notification-actions";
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
    void ensureCategories();
    void useNotificationStore.getState().load();
    // A sign-out that happened offline: detach the previous member's row now.
    void flushPendingReleases();
    // Coming back from the phone's Settings: the bell dot and the turn-on card follow the new permission.
    const appState = AppState.addEventListener("change", (status) => {
      if (status === "active") void useNotificationStore.getState().refreshPermission();
    });
    return () => appState.remove();
  }, []);

  useEffect(() => {
    if (!loaded || !enabled) return;
    registerIfPermitted(session, topics).catch(() => undefined);
  }, [loaded, enabled, session?.user.id, topics.news, topics.radio]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const open = (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      // Reply / Mark as read on a chat alert: handled in place, no navigation.
      if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) {
        void handleChatAction(response, CHAT_REPLY_ACTION).catch(() => undefined);
        return;
      }
      try {
        const raw = response.notification.request.content.data?.url;
        const route = resolveDeepLink(typeof raw === "string" ? raw : null);
        // Queued until the navigator is mounted; the same tap is handled once.
        if (route) navigateWhenReady(route, `notification:${response.notification.request.identifier}:${response.actionIdentifier}`);
      } catch {
        // A malformed payload must never break the launch.
      }
    };
    // Cold start from a tapped notification.
    if (!handledInitial.current) {
      handledInitial.current = true;
      Notifications.getLastNotificationResponseAsync().then(open, () => undefined);
    }
    const subscription = Notifications.addNotificationResponseReceivedListener(open);
    return () => subscription.remove();
  }, []);
}
