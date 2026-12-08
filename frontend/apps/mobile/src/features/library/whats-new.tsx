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
import { ScrollView, StyleSheet, View } from "react-native";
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

export const WHATS_NEW: { icon: Icon; title: string; note: string }[] = [
  { icon: "cloud-offline", title: "Calmer when the signal drops", note: "A small pill at the bottom says you're offline or reconnecting, instead of a banner over the screen. Chats stay steady and show “Waiting for network…” at the top." },
  { icon: "chatbubbles", title: "Unread count on Square", note: "The Square button shows how many messages you haven't read yet. Muted chats don't count." },
  { icon: "swap-horizontal", title: "Instant swipes", note: "Swipe between sections and the next one is already there, with no blank screen first." },
  { icon: "image", title: "Full story photos", note: "The photo at the top of a story now shows whole, never stretched or cut off." },
  { icon: "people", title: "Faces in group chats", note: "See each member's photo beside their messages in groups, including people who joined with Google." },
  { icon: "location", title: "More Epe Division towns", note: "Weather and Map AI now know Iraye, Odomola, Poka, Noforija, Eredo, Lakowe, Awoyaya and many more." },
  { icon: "eye-off", title: "Your chat privacy, your choice", note: "Me → Privacy & Security → Chat privacy: choose who sees your last seen, when you're online, your photo and about, turn off read receipts or typing, and pick who can add or message you." },
  { icon: "filter", title: "A tidier Square", note: "Filter chats by Unread, Mentions, Personal or Groups, see who's online, messages you started but didn't send and “You:” in the list, and mark everything read in one tap." },
  { icon: "map", title: "Map AI shortcuts", note: "One-tap nearest hospital, pharmacy, fuel or ATM, your recent questions, saved places, arrival times, a rain check for your trip and an easy way to share where you are." },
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
          {WHATS_NEW.map((item) => (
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
