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
  { icon: "search", title: "Map AI finds places itself", note: "Spell a place how you say it, like Agbowah, Norforija or Odomola, and Map AI still knows it. When a village isn't pinned yet, Map AI looks it up on the map for you, and asking for the nearest hospital, police station or school shows how far each one is." },
  { icon: "navigate", title: "Map AI knows Epe better", note: "Ask for Itamarun, Epe local government, the Fish junction, Noforija, Imokun or any of more than 140 Epe villages and Map AI answers straight away with where it is and the way there, even if you spell it a little differently. You can also pick these villages as your area." },
  { icon: "storefront", title: "Richer shopping", note: "Every shop now has a big photo, its price range and quick WhatsApp and call buttons. Search inside a shop, sort by price, show only what's in stock, and check out in two easy steps." },
  { icon: "footsteps", title: "Forms in easy steps", note: "Long forms, like adding a product, now go step by step with Back and Next, so the main button is always on screen." },
  { icon: "phone-landscape", title: "Full screen sideways", note: "Turn your phone sideways and pages fill the whole screen again." },
  { icon: "flash", title: "Chats open instantly", note: "Your recent chats are made ready before you tap them, so their messages show straight away while anything new loads in." },
  { icon: "leaf", title: "A lighter app", note: "Profile photos and small pictures download at a smaller size, the app has less to load when it starts, and its storage stays inside the limit you choose in Me → Data and storage." },
  { icon: "hand-left", title: "A fuller app tour", note: "The guide now also shows chats, stores, everyday help and settings. Take it again any time from Me → Take the app tour." },
  { icon: "bag-handle", title: "Stores", note: "Shop from businesses across Epe Division: see products and prices, fill a basket and check out with the seller on WhatsApp, by email or by phone. Own a listed business? Open your store in Me → Your store." },
  { icon: "checkbox", title: "More chat tools", note: "Select several messages to copy, star, forward or delete them at once. Clear or delete a chat, mark it unread, jump to a date and remove a friend from the ⋮ menu." },
  { icon: "tablet-landscape", title: "Made for tablets", note: "On a tablet or a wide screen, pages sit in a comfortable centred column and pictures size themselves to fit." },
  { icon: "phone-portrait", title: "Your chats on every phone", note: "Sign in on a new or replacement phone and your messages are there straight away, even if your old phone is lost. Signing out and back in on the same phone keeps everything." },
  { icon: "swap-horizontal", title: "Swipe between sections", note: "Swipe left or right to move between Home, News, Square and the other sections. You can turn it off in Settings." },
  { icon: "shield-checkmark", title: "Clearer privacy and terms", note: "Our Privacy policy, Terms of use and Community guidelines are rewritten in plain words, and the app now explains why it needs your contacts or location before it asks." },
  { icon: "checkmark-done", title: "Messages that never go missing", note: "A message you send shows straight away and is sent once, even if you were offline. Chat lists and alerts show the real text, and a message that came before your phone was ready arrives as soon as the sender is online." },
  { icon: "cloud-download", title: "Chats without signal", note: "Your recent chats are saved on your phone in the background (not with Data Saver or a low battery), so you can open and read them with no network, like on Telegram." },
  { icon: "happy", title: "Big, lively emoji", note: "Send one to three emoji on their own and they show large and animated. Tap to play again." },
  { icon: "apps", title: "A better emoji panel", note: "Emoji and stickers open right under your message instead of the keyboard, with your recent emoji first and a delete key. Type “:fire” or “:laugh” for quick picks. Choosing a sticker sends it and closes the panel." },
  { icon: "heart", title: "More ways to use a message", note: "Double-tap a message to ❤️ it. Long-press to reply privately, share, or see when it was delivered and read. Phone numbers and email addresses in messages can be tapped." },
  { icon: "download", title: "Export a chat", note: "Chat info → Export chat saves the conversation as a text file you can keep or share." },
  { icon: "mic", title: "Smoother voice notes", note: "Voice notes stop at the end, and the 1×, 1.5× and 2× speed button is easy to see." },
  { icon: "call", title: "Find friends from your contacts", note: "Add your phone number when you sign up (or once, later). Square → new chat shows contacts already on EPE LAWA and lets you invite the rest. Only a scrambled code of each number is ever sent." },
  { icon: "people-circle", title: "Who's in the group", note: "Every member can see and search a group's members, including the General chat. New members get a friendly welcome with their name tagged." },
  { icon: "contrast", title: "Easier to read in dark mode", note: "Clearer text, buttons and badges across the whole app at night." },
  { icon: "sync", title: "Update automatically", note: "Me → Update automatically opens Google Play for each new version when you're on Wi-Fi.", android: true },
  { icon: "refresh", title: "Refresh at the top", note: "In a chat, the refresh button now sits at the top, away from where you type." },
  { icon: "cloud-offline", title: "Calmer when the signal drops", note: "A small pill at the bottom says you're offline or reconnecting, instead of a banner over the screen. Chats stay steady and show “Waiting for network…” at the top." },
  { icon: "chatbubbles", title: "Unread count on Square", note: "The Square button shows how many messages you haven't read yet. Muted chats don't count." },
  { icon: "swap-horizontal", title: "Instant swipes", note: "When you swipe between sections, the next one is already there, with no blank screen first." },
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
