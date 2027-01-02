/**
 * The app update popup. Shows after the splash when Admin Settings → App
 * updates lists a newer version than this build:
 * - optional: "Update now" (opens the Play Store / App Store) and "Remind me
 *   later" (quiet for a day, for that version);
 * - required (this build is older than the minimum): "Update now" only, and
 *   the popup cannot be closed.
 * It never stacks on the first-launch notifications popup or the tour.
 * "What's new" shows the note written in Admin Settings, when there is one.
 */
import { useEffect, useRef, useState } from "react";
import { Animated, AppState, Linking, Modal, Platform, ScrollView, StyleSheet, View } from "react-native";
import NetInfo from "@react-native-community/netinfo";
import { StatusBar } from "expo-status-bar";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { colors, gradients, radius, shadow, spacing } from "../../theme";
import { AppText } from "../../components/ui/text";
import { Button } from "../../components/ui/button";
import { showToast } from "../../components/ui/dialog";
import { useNotificationStore } from "../notifications/store";
import { useTour } from "../tour/store";
import { shouldAutoOpenUpdate, storeLinks } from "./decide";
import { appPackageName, currentAppVersion, useAppUpdate } from "./store";
import { usePrefs } from "../library/prefs";
import { readJson, writeJson } from "../../lib/storage";
import { ENTER_EASING, ENTER_MS } from "../../lib/motion";

const SHOW_DELAY_MS = 1200;
const AUTO_OPENED_FILE = "app-update-auto-opened.v1";

export async function openStore(iosUrl: string): Promise<boolean> {
  const links = storeLinks(Platform.OS, appPackageName(), iosUrl);
  try {
    await Linking.openURL(links.primary);
    return true;
  } catch {
    try {
      await Linking.openURL(links.fallback);
      return true;
    } catch {
      showToast(Platform.OS === "ios"
        ? "The App Store could not be opened. Search for EPE LAWA in the App Store."
        : "The store could not be opened. Search for EPE LAWA in the Play Store.", { icon: "alert-circle" });
      return false;
    }
  }
}

export function AppUpdatePrompt() {
  const decision = useAppUpdate((s) => s.decision);
  const iosUrl = useAppUpdate((s) => s.settings?.iosUrl ?? "");
  const notificationsBusy = useNotificationStore((s) => !s.loaded || !s.asked || s.modalVisible);
  const tourActive = useTour((s) => s.active !== null);
  const [ready, setReady] = useState(false);
  const scale = useRef(new Animated.Value(0.92)).current;

  // Check after the splash and whenever the app comes back to the front (throttled in the store).
  useEffect(() => {
    void useAppUpdate.getState().check({ force: true });
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void useAppUpdate.getState().check();
    });
    const timer = setTimeout(() => setReady(true), SHOW_DELAY_MS);
    return () => {
      sub.remove();
      clearTimeout(timer);
    };
  }, []);

  // "Update automatically" (Settings → About): on Wi-Fi, a new version opens in
  // Google Play by itself, once per version. Google Play does the installing —
  // this app can't replace itself without the store (see the T133 notes).
  useEffect(() => {
    if (decision.kind !== "optional" || Platform.OS !== "android") return;
    const latest = decision.latest;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const run = async () => {
      const prefs = usePrefs.getState();
      const network = await NetInfo.fetch().catch(() => null);
      if (!live || !shouldAutoOpenUpdate({
        platform: Platform.OS,
        autoUpdate: prefs.autoUpdate,
        decision,
        connection: network?.type ?? "unknown",
        expensive: (network?.details as { isConnectionExpensive?: boolean } | null)?.isConnectionExpensive === true,
      })) return;
      const opened = await readJson<string | null>(AUTO_OPENED_FILE, null);
      if (!live || opened === latest) return;
      showToast(`Opening Google Play to update EPE LAWA to ${latest}…`, { icon: "cloud-download-outline" });
      timer = setTimeout(() => {
        void (async () => {
          const didOpen = await openStore(iosUrl);
          if (didOpen && live) await writeJson(AUTO_OPENED_FILE, latest);
        })().catch(() => undefined);
      }, 1800);
    };
    void run().catch(() => undefined);
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [decision, iosUrl]);

  const required = decision.kind === "required";
  // A required update shows over anything; an optional one waits its turn.
  const visible = ready && decision.kind !== "none" && (required || (!notificationsBusy && !tourActive));

  useEffect(() => {
    if (required && useNotificationStore.getState().modalVisible) useNotificationStore.getState().closeModal();
  }, [required]);

  useEffect(() => {
    if (!visible) return;
    scale.setValue(0.92);
    Animated.timing(scale, { toValue: 1, duration: ENTER_MS, easing: ENTER_EASING, useNativeDriver: true }).start();
  }, [visible, scale]);

  if (decision.kind === "none") return null;
  const later = () => void useAppUpdate.getState().remindLater();
  const version = currentAppVersion();

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={required ? () => undefined : later}>
      <StatusBar style="light" hidden={false} />
      <View style={styles.scrim}>
        <Animated.View style={[styles.sheet, { transform: [{ scale }] }]} accessibilityViewIsModal>
          <LinearGradient colors={[...gradients.hero]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
            <View style={styles.badge}>
              <Ionicons name={required ? "arrow-up-circle" : "sparkles"} size={30} color={colors.heading} />
            </View>
            <AppText variant="headline" tone="inverse" style={styles.center} accessibilityRole="header">
              {required ? "Please update EPE LAWA" : "A new version of EPE LAWA is ready"}
            </AppText>
            <AppText variant="small" tone="inverseMuted" style={styles.center}>
              {required
                ? `This version${version ? ` (${version})` : ""} is no longer supported. Update to keep using the app. Your account and saved things stay as they are.`
                : `Version ${decision.latest} is in the ${Platform.OS === "ios" ? "App Store" : "Play Store"}${version ? `. You have ${version}` : ""}.`}
            </AppText>
          </LinearGradient>
          <View style={styles.body}>
            {decision.notes ? (
              <View style={styles.notes}>
                <AppText variant="label" tone="accent">What’s new</AppText>
                <ScrollView style={styles.notesScroll} nestedScrollEnabled>
                  <AppText variant="small">{decision.notes}</AppText>
                </ScrollView>
              </View>
            ) : null}
            <Button label="Update now" icon="download-outline" onPress={() => void openStore(iosUrl)} fullWidth />
            {required ? null : <Button label="Remind me later" variant="ghost" onPress={later} fullWidth />}
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: colors.scrim, justifyContent: "center", padding: spacing.xl },
  sheet: { backgroundColor: colors.surface, borderRadius: radius.xl, overflow: "hidden", ...shadow.raised },
  hero: { alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.xl, paddingTop: spacing.xxl, paddingBottom: spacing.xl },
  badge: { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center", marginBottom: spacing.sm },
  center: { textAlign: "center" },
  body: { padding: spacing.lg, gap: spacing.md },
  notes: { gap: spacing.xs, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.cloud },
  notesScroll: { maxHeight: 160 },
});
