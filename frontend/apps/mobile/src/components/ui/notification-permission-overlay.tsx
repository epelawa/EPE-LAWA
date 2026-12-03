import { useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import * as Notifications from "expo-notifications";
import { Feather } from "@expo/vector-icons";
import * as SecureStore from "expo-secure-store";
import { AppText } from "./text";
import { Button } from "./button";
import { colors, radius, spacing } from "../../theme";
import { useAuth } from "../../stores/auth";
import { requestPushRegistration } from "../../features/notifications/service";

/**
 * Notification permission overlay (docs/mobile/STAGE-2-IMPLEMENTATION-PLAN.md §5):
 * one branded, honest explanation of what push delivers — raised exactly once,
 * only for signed-in members whose permission is still undecided, and only from
 * this explicit surface so the OS prompt is never a surprise. "Not now" is kept
 * for the session and never re-shown; a member who answered the OS prompt with
 * a denial is never asked again here either.
 */

const DISMISS_KEY = "push_overlay_dismissed_at";

type OverlayState = "loading" | "waiting" | "hidden";

export function NotificationPermissionOverlay(): React.JSX.Element | null {
  const session = useAuth((s) => s.session);
  const [state, setState] = useState<OverlayState>("loading");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!session) {
        if (!cancelled) setState("hidden");
        return;
      }
      try {
        const [dismissed, permission] = await Promise.all([
          SecureStore.getItemAsync(DISMISS_KEY),
          Notifications.getPermissionsAsync(),
        ]);
        if (cancelled) return;
        const askable = permission.status === "undetermined" && permission.canAskAgain !== false;
        setState(!dismissed && askable ? "waiting" : "hidden");
      } catch {
        if (!cancelled) setState("hidden");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session]);

  const dismiss = async () => {
    setState("hidden");
    try {
      await SecureStore.setItemAsync(DISMISS_KEY, new Date().toISOString());
    } catch {
      // A failed flag only means the overlay may appear again next launch.
    }
  };

  const enable = async () => {
    if (!session || busy) return;
    setBusy(true);
    setNote(null);
    try {
      const result = await requestPushRegistration(session);
      if (result.status === "denied") {
        setNote("Notifications stay off. You can enable them later in device settings.");
      } else if (result.status === "unavailable") {
        setNote("We couldn't reach the notification service just now. Try again later.");
        await dismiss();
        return;
      }
      await dismiss();
    } finally {
      setBusy(false);
    }
  };

  if (state !== "waiting") return null;

  return (
    <Modal transparent animationType="fade" visible onRequestClose={() => void dismiss()}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => void dismiss()} accessibilityLabel="Dismiss notification prompt" />
        <View style={styles.card}>
          <View style={styles.badge}>
            <Feather name="bell" size={26} color={colors.cloud} />
          </View>
          <AppText variant="headline" style={styles.title}>
            Never miss a story
          </AppText>
          <AppText variant="body" style={styles.body}>
            Get a notification when the newsroom publishes breaking news, when radio goes
            live and when someone replies to your thread. You choose what to receive, and
            you can turn this off any time.
          </AppText>
          {note ? (
            <AppText variant="caption" style={styles.note}>
              {note}
            </AppText>
          ) : null}
          <Button label={busy ? "Turning on…" : "Turn on notifications"} onPress={() => void enable()} disabled={busy} />
          <Pressable onPress={() => void dismiss()} accessibilityRole="button" accessibilityLabel="Not now" style={styles.later}>
            <AppText variant="caption" style={styles.laterText}>
              Not now
            </AppText>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(10, 16, 35, 0.55)",
    justifyContent: "flex-end",
  },
  card: {
    margin: spacing.lg,
    marginBottom: spacing.xl,
    padding: spacing.xl,
    borderRadius: radius.card,
    backgroundColor: colors.white,
    gap: spacing.md,
  },
  badge: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.navy,
  },
  title: { color: colors.ink },
  body: { color: colors.inkMuted },
  note: { color: colors.warning },
  later: { alignItems: "center", paddingVertical: spacing.xs },
  laterText: { color: colors.inkMuted },
});
