/**
 * "What's new" — shown once after the app updates (never on a fresh install).
 * Static, bundled copy: no network. Members' changes only: admin and newsroom
 * tools never appear here.
 *
 * It opens only once the splash has fully finished, on Home, with the app
 * unlocked and no other popup (update, notifications, tour) on screen, so it
 * never covers the splash or stacks on another sheet.
 */
import { useEffect, useState } from "react";
import { useSegments } from "expo-router";
import { Platform, ScrollView, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../theme";
import { Sheet } from "../../components/ui/sheet";
import { AppText } from "../../components/ui/text";
import { Button } from "../../components/ui/button";
import { APP_BUILD_ID, APP_VERSION } from "../../lib/config";
import { useLibrary } from "./store";
import { usePrefs } from "./prefs";
import { useLaunch } from "../../lib/launch";
import { useAppLock } from "../security/app-lock";
import { useAppUpdate } from "../app-update/store";
import { useNotificationStore } from "../notifications/store";
import { useTour } from "../tour/store";

type Icon = keyof typeof Ionicons.glyphMap;

/** `android: true` items describe Google Play features and are hidden on iPhones (App Review 2.3.10). */
export const WHATS_NEW: { icon: Icon; title: string; note: string; android?: true }[] = [
  { icon: "navigate", title: "Your arrow leads the way", note: "On the map, you are now an arrow that points the way you are moving — not just a dot. Ask about any place and the Start Journey button is already on the card; one tap and you're on your way." },
  { icon: "cloud-offline", title: "Read your chats with no data", note: "Up to 300 of the latest messages in each chat stay on your phone, sealed with your phone's own key. Turn your data off and your chats still open at once — scroll back through weeks of history, like on WhatsApp." },
  { icon: "newspaper", title: "News works with no data", note: "The news you've read before stays on your phone. Open the News page with data off and your stories are there straight away — no waiting — and anything new arrives when you're back online." },
  { icon: "map", title: "Map AI remembers places offline", note: "Places you've asked about before answer instantly, even with data off — saved on your phone the first time you asked. Only brand-new questions need the network." },
  { icon: "hand-left", title: "Hold a message for the full menu", note: "Press and hold any message for quick reactions plus Reply, Copy text, Share, Reply privately, Message info, Forward, Select, Star, Pin, Edit, Delete for me and Delete for everyone — the same set you know from Telegram." },
  { icon: "checkmark-done", title: "See when they read your last message", note: "In your chat list, your own last message now shows a tick — and a double tick once the other person has read it, without opening the chat." },
  { icon: "save", title: "Save branded screenshots to your phone", note: "The branded screenshot maker now has a Save button that puts the picture straight into your photos, plus 15 fresh looks to choose from — gradients, frames and a phone cutout that crops itself." },
  { icon: "link", title: "Read the original story", note: "When a story first appeared somewhere else, a button at the bottom of the article takes you straight to the original report." },
  { icon: "radio", title: "The radio tells you what's next", note: "The player now shows the programme coming up, and the Radio page has a Thursday 1:30 pm alert — get a notification the moment the show goes on air, even with the app closed." },
];

/** Longest wait for the after-splash update check before What's New may open. */
const UPDATE_WAIT_MS = 6000;

export function WhatsNew() {
  const loaded = usePrefs((s) => s.loaded);
  const seen = usePrefs((s) => s.whatsNewSeen);
  const markSeen = usePrefs((s) => s.markWhatsNewSeen);
  const libraryLoaded = useLibrary((s) => s.loaded);
  const hasHistory = useLibrary((s) => s.recent.length > 0 || s.saved.length > 0);
  const [open, setOpen] = useState(false);
  // Only after the splash has finished, on Home, unlocked, with nothing else on screen.
  const splashDone = useLaunch((l) => l.splashDone);
  const segments = useSegments() as string[];
  const onHome = segments[0] === "(tabs)" && (segments[1] === undefined || segments[1] === "home");
  const locked = useAppLock((a) => !a.loaded || (a.enabled && a.locked));
  const updateShowing = useAppUpdate((u) => u.decision.kind !== "none");
  // The update check runs right after the splash; wait for its answer so the two never stack
  // (or at most UPDATE_WAIT_MS, so a stalled network call cannot hold What's New back forever).
  const updateChecked = useAppUpdate((u) => u.checkedAt > 0 && !u.checking);
  const [updateWaitOver, setUpdateWaitOver] = useState(false);
  useEffect(() => {
    if (!splashDone) return;
    const timer = setTimeout(() => setUpdateWaitOver(true), UPDATE_WAIT_MS);
    return () => clearTimeout(timer);
  }, [splashDone]);
  const notificationsShowing = useNotificationStore((n) => n.modalVisible);
  const tourShowing = useTour((t) => t.active !== null);
  const clear = splashDone && onHome && !locked && (updateChecked || updateWaitOver) && !updateShowing && !notificationsShowing && !tourShowing;

  useEffect(() => {
    // Keyed on the build (version + build number), so every update shows it once, even when the version name stays the same.
    if (!loaded || !libraryLoaded || seen === APP_BUILD_ID) return;
    // Fresh installs skip the sheet: everything is new to them anyway.
    if (seen === null && !hasHistory) {
      markSeen(APP_BUILD_ID);
      return;
    }
    if (!clear) return;
    // A short beat after Home settles, so it never lands mid-transition.
    const timer = setTimeout(() => setOpen(true), 700);
    return () => clearTimeout(timer);
  }, [loaded, libraryLoaded, seen, hasHistory, markSeen, clear]);

  // An update popup takes priority: What's New steps aside while it shows and comes back after.
  const visible = open && !updateShowing;
  useEffect(() => {
    useLaunch.getState().setWhatsNewOpen(visible);
    return () => useLaunch.getState().setWhatsNewOpen(false);
  }, [visible]);

  const close = () => {
    setOpen(false);
    markSeen(APP_BUILD_ID);
  };

  return (
    <Sheet visible={visible} onClose={close} title="What’s new" subtitle={`EPE LAWA ${APP_VERSION}`}>
      <View style={styles.list}>
        {/* Scrolls on small phones or large text, so "Got it" always stays on screen. */}
        <ScrollView style={styles.scroll} contentContainerStyle={styles.items} showsVerticalScrollIndicator={false}>
          {WHATS_NEW.filter((item) => !item.android || Platform.OS === "android").map((item) => (
            <View key={item.title} style={styles.item}>
              <View style={styles.icon}><Ionicons name={item.icon} size={18} color={colors.royalSteel} /></View>
              <View style={styles.flex}>
                <AppText variant="subtitle">{item.title}</AppText>
                <AppText variant="caption">{item.note}</AppText>
              </View>
            </View>
          ))}
        </ScrollView>
        <Button label="Got it" onPress={close} fullWidth />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.md, paddingBottom: spacing.md, flexShrink: 1 },
  scroll: { flexShrink: 1 },
  items: { gap: spacing.md },
  item: { flexDirection: "row", gap: spacing.md, alignItems: "flex-start" },
  icon: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: colors.mist, alignItems: "center", justifyContent: "center" },
  flex: { flex: 1, gap: 2 },
});
