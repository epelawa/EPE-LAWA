import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useGestures } from "../src/features/gestures/store";
import { Linking, Platform, Pressable, StyleSheet, Switch, View } from "react-native";
import { ScrollView } from "../src/components/ui/scroll";
import { LinearGradient } from "expo-linear-gradient";
import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, gradients, radius, spacing } from "../src/theme";
import { AppText } from "../src/components/ui/text";
import { Group, Row, toggleColors } from "../src/components/ui/settings-rows";
import { Avatar } from "../src/components/ui/avatar";
import { Badge } from "../src/components/ui/badge";
import { Button } from "../src/components/ui/button";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../src/components/ui/detail-header";
import { useTabContentPadding } from "../src/components/ui/tab-bar";
import { memberEmail, memberName, useAuth, memberAvatarUrl } from "../src/stores/auth";
import { pushActive, useNotificationStore } from "../src/features/notifications/store";
import { useUnreadAdminCount, useUnreadCount } from "../src/features/notifications/unread";
import { CountBadge } from "../src/components/ui/count-badge";
import { disablePushDevice, registerIfPermitted, sendTestNotification } from "../src/features/notifications/service";
import { signOutEverywhere } from "../src/features/auth/account";
import { forgetSavedLogin } from "../src/features/auth/remember";
import { TEXT_SCALES, textScaleLabel, useLibrary } from "../src/features/library/store";
import { APP_VERSION, siteLink } from "../src/lib/config";
import { openInApp } from "../src/lib/browser";
import { haptic } from "../src/lib/haptics";
import { confirmDialog, showDialog, showToast } from "../src/components/ui/dialog";
import * as Clipboard from "expo-clipboard";
import { appSigningSha1 } from "../modules/epe-traffic";
import { lastGoogleFailure } from "../src/features/auth/google";
import { openShare } from "../src/components/ui/share-sheet";
import { useQueryClient } from "@tanstack/react-query";
import { usePrefs } from "../src/features/library/prefs";
import { useFavourites } from "../src/features/library/favourites";
import { daysThisWeek, loadReadingDays, streak } from "../src/features/library/habits";
import { clearOfflineData } from "../src/lib/offline-cache";
import { clearCachedFiles } from "../src/lib/cache-manager";
import { AppLockRows, AutoUpdateRow, ChatBackupGroup, DownloadDataRow, StorageRows, UpdateNoticesRow } from "../src/features/settings/sections";
import { t, type TextKey } from "../src/lib/i18n";
import { useAdminMode } from "../src/features/admin/mode";
import { currentAppVersion, useAppUpdate } from "../src/features/app-update/store";
import { openStore } from "../src/features/app-update/update-prompt";
import { useTour } from "../src/features/tour/store";
import { useDataSaverEnabled } from "../src/features/data/saver";
import { reloadAppAsync } from "expo";
import { saveThemeMode, theme, THEME_MODES, themeWouldChange, type ThemeMode } from "../src/theme/mode";

const PACKAGE = "com.epelawa.mobile";
const PLAY_STORE = `https://play.google.com/store/apps/details?id=${PACKAGE}`;

function Stat({ value, label, onPress }: { value: number | string; label: string; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? "button" : undefined} accessibilityLabel={`${value} ${label}`} style={({ pressed }) => [styles.stat, pressed && styles.pressed]}>
      <AppText variant="title" tone="inverse">
        {value}
      </AppText>
      <AppText variant="caption" tone="inverseMuted">
        {label}
      </AppText>
    </Pressable>
  );
}


/**
 * Profile hub: who you are, your saved stories and reading history, reader
 * text size, notifications, account security (change password, sign out
 * everywhere, delete account) and the EPE LAWA links. Guests get a sign-in
 * card instead of a profile and still keep their on-phone library.
 */
export default function AccountScreen() {
  const { section } = useLocalSearchParams<{ section?: string }>();
  return <AccountView section={SETTINGS_SECTIONS.find((s) => s.id === section)?.id ?? null} />;
}

/** Compact Settings: the hub lists these sub-pages (`/account?section=…`). */
type SectionId = "account" | "privacy" | "notifications" | "appearance" | "storage" | "about";
const SETTINGS_SECTIONS: { id: SectionId; icon: keyof typeof Ionicons.glyphMap; title: TextKey; note: TextKey; member?: boolean }[] = [
  { id: "account", icon: "person-outline", title: "settings.account", note: "settings.account.note" },
  { id: "privacy", icon: "shield-checkmark-outline", title: "settings.privacy", note: "settings.privacy.note" },
  { id: "notifications", icon: "notifications-outline", title: "settings.notifications", note: "settings.notifications.note" },
  { id: "appearance", icon: "color-palette-outline", title: "settings.appearance", note: "settings.appearance.note" },
  { id: "storage", icon: "server-outline", title: "settings.storage", note: "settings.storage.note" },
  { id: "about", icon: "information-circle-outline", title: "settings.about", note: "settings.about.note" },
];

/**
 * Profile and settings; also the "Me" section of the bottom bar (`asTab`: no back arrow, clears the dock).
 * Without `section` it is the hub (profile card, admin, the six settings pages, sign out); with one it is that sub-page.
 */
export function AccountView({ asTab = false, section = null }: { asTab?: boolean; section?: SectionId | null }) {
  const hub = section === null;
  const show = (id: SectionId) => section === id;
  const tabPadding = useTabContentPadding();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const session = useAuth((s) => s.session);
  const profile = useAuth((s) => s.profile);
  const signOut = useAuth((s) => s.signOut);
  const adminAccess = useAdminMode((s) => (s.userId === (session?.user.id ?? null) ? s.access : "unknown"));
  const startInAdmin = useAdminMode((s) => s.startInAdmin);
  const setStartInAdmin = useAdminMode((s) => s.setStartInAdmin);
  // Ask again every time Account opens: someone the owner just made staff gets the
  // admin rows (and the "Open in admin mode" switch) without signing out.
  // Members never see the admin rows.
  const userId = session?.user.id ?? null;
  useFocusEffect(useCallback(() => {
    if (userId) void useAdminMode.getState().check(userId, { force: true });
  }, [userId]));
  const notifications = useNotificationStore();
  const unread = useUnreadCount();
  const adminUnread = useUnreadAdminCount(adminAccess === "yes");
  const updateReady = useAppUpdate((s) => s.decision.kind !== "none");
  const pushBlocked = notifications.enabled && !pushActive(notifications);
  // The compact hub shows what is waiting inside each page: the same red count badge
  // and status icons the rows inside use.
  const hubStatus = (id: SectionId): ReactNode => {
    if (id === "account" && session && unread > 0) return <CountBadge count={unread} />;
    if (id === "notifications" && pushBlocked) return <Ionicons name="alert-circle" size={20} color={colors.warning} accessibilityLabel="Blocked in your phone settings" />;
    if (id === "about" && updateReady) return <CountBadge count={1} />;
    return undefined;
  };
  const hubNote = (id: SectionId): string => {
    if (id === "account" && session && unread > 0) return `${unread === 1 ? "1 new notification" : `${unread} new notifications`} · ${t("settings.account.note")}`;
    if (id === "notifications" && pushBlocked) return "Alerts are blocked in your phone settings";
    if (id === "about" && updateReady) return "A new version of EPE LAWA is ready";
    return t(SETTINGS_SECTIONS.find((s) => s.id === id)!.note);
  };
  const library = useLibrary();
  const favourites = useFavourites((s) => s.items.length);
  useEffect(() => { void useFavourites.getState().load(); }, []);
  const [testNote, setTestNote] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const dataSaver = usePrefs((s) => s.dataSaver);
  const setDataSaver = usePrefs((s) => s.setDataSaver);
  const brandedScreenshots = usePrefs((s) => s.brandedScreenshots);
  const setBrandedScreenshots = usePrefs((s) => s.setBrandedScreenshots);
  const saverNow = useDataSaverEnabled();
  const swipeSections = useGestures((g) => g.sections);
  const swipeTabs = useGestures((g) => g.subTabs);
  const swipeHaptics = useGestures((g) => g.haptics);
  const setGesture = useGestures((g) => g.set);
  const [readingDays, setReadingDays] = useState<string[]>([]);
  useEffect(() => {
    void loadReadingDays().then(setReadingDays);
  }, []);
  const readStreak = streak(readingDays);
  const weekDays = daysThisWeek(readingDays);
  // Clear cache: offline copies, pictures and downloaded chat files. The sign-in, unsent messages
  // (outbox), the sealed chats and saved stories are never touched.
  const freeSpace = async (): Promise<boolean> => {
    const ok = await confirmDialog({ title: "Clear cache?", message: "Offline copies of news and businesses, pictures and downloaded chat files are removed and download again when needed. You stay signed in, unsent messages stay, and your chats, saved stories and settings are kept.", confirmLabel: "Clear cache", icon: "trash-outline" });
    if (!ok) return false;
    const snapshotCleared = await clearOfflineData(queryClient);
    const filesCleared = await clearCachedFiles();
    const complete = snapshotCleared && filesCleared;
    if (complete) haptic.success();
    showToast(complete ? "Cache cleared" : "Some cache files could not be cleared. Your saved work was not reset.", { icon: complete ? "checkmark-circle-outline" : "alert-circle-outline" });
    return complete;
  };

  useEffect(() => {
    void library.load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setTopic = async (topic: "news" | "radio", value: boolean) => {
    const topics = { ...notifications.topics, [topic]: value };
    await notifications.save({ topics });
    if (notifications.enabled) {
      if (!topics.news && !topics.radio) {
        await disablePushDevice(session);
        await notifications.save({ enabled: false });
      } else {
        await registerIfPermitted(session, topics);
      }
    }
  };

  const toggleAll = async (value: boolean) => {
    if (value) {
      notifications.openModal();
      return;
    }
    await disablePushDevice(session);
    await notifications.save({ enabled: false });
  };

  const testAlert = async () => {
    const shown = await sendTestNotification();
    setTestNote(shown ? "A test alert is on its way — check your notification shade." : "Notifications are blocked for EPE LAWA. Allow them in your phone settings first.");
    if (shown) haptic.success();
    else haptic.warning();
  };

  const confirmSignOut = async () => {
    const ok = await confirmDialog({ title: "Sign out?", message: "You can keep reading as a guest. Your saved stories stay on this phone.", confirmLabel: "Sign out", destructive: true, icon: "log-out-outline" });
    if (ok) void signOut().then(() => router.replace("/(tabs)/home"));
  };

  const confirmSignOutEverywhere = async () => {
    const ok = await confirmDialog({ title: "Sign out everywhere?", message: "This signs your account out of every phone and browser, including this one. Use it if you've lost a device or shared your password.", confirmLabel: "Sign out everywhere", destructive: true, icon: "shield-checkmark-outline" });
    if (!ok) return;
    // Global sign-out first, then the local tidy-up: even if a step fails offline,
    // the phone still ends on Home signed out (the store's own guard runs in finally).
    try {
      await signOutEverywhere();
      await forgetSavedLogin();
    } catch { /* a failed server call must not leave the phone stuck */ }
    await signOut().catch(() => undefined);
    router.replace("/(tabs)/home");
  };

  const confirmForgetLogin = async () => {
    const ok = await confirmDialog({ title: "Forget saved sign-in?", message: "This phone stops filling in your email and password. You stay signed in until you sign out.", confirmLabel: "Forget", icon: "key-outline" });
    if (!ok) return;
    await forgetSavedLogin();
    showToast("Saved sign-in removed from this phone.", { icon: "checkmark-circle-outline" });
  };

  // iPhone: never mention or link another platform's store (App Review 2.3.10). The
  // website's get-the-app page sends each visitor to the right store.
  const shareUrl = Platform.OS === "ios" ? (useAppUpdate.getState().settings?.iosUrl || siteLink("/get-the-app")) : PLAY_STORE;
  const shareApp = () => openShare({ title: "EPE LAWA", url: shareUrl, text: "News, radio and community for Epe, Lagos. Get the app:" });

  const rateApp = () => {
    if (Platform.OS === "ios") {
      const iosUrl = useAppUpdate.getState().settings?.iosUrl ?? "";
      const review = /^https:\/\/apps\.apple\.com\//.test(iosUrl) ? `${iosUrl.split("?")[0]}?action=write-review` : null;
      if (review) void Linking.openURL(review).catch(() => void openInApp(review));
      else showToast("Rating opens once EPE LAWA is on the App Store.", { icon: "star-outline" });
      return;
    }
    const market = `market://details?id=${PACKAGE}`;
    void Linking.openURL(market).catch(() => void openInApp(PLAY_STORE));
  };

  const installedVersion = currentAppVersion() ?? APP_VERSION;
  // Google sign-in works only when this exact fingerprint is registered for com.epelawa.mobile.
  const showSignature = async () => {
    const sha1 = appSigningSha1();
    const failure = lastGoogleFailure ? `\n\nLast Google sign-in problem: ${lastGoogleFailure.result}${lastGoogleFailure.code ? ` (${lastGoogleFailure.code})` : ""}.` : "";
    const choice = await showDialog({
      title: "App signature (SHA-1)",
      message: sha1
        ? `${sha1}\n\nGoogle sign-in needs this fingerprint on the Android app com.epelawa.mobile in Firebase (project epelawa2026).${failure}`
        : `This version of the app cannot read its signature.${failure}`,
      icon: "finger-print-outline",
      actions: sha1 ? [{ id: "close", label: "Close", style: "cancel" }, { id: "copy", label: "Copy" }] : [{ id: "close", label: "Close", style: "cancel" }],
    });
    if (choice === "copy" && sha1) {
      await Clipboard.setStringAsync(sha1).catch(() => undefined);
      showToast("Fingerprint copied", { icon: "copy-outline" });
    }
  };
  // Light / dark / automatic. Screens paint their colours once, so a change restarts the app to repaint everything.
  const [themeMode, setThemeMode] = useState<ThemeMode>(theme.mode);
  const pickTheme = async (mode: ThemeMode) => {
    if (mode === themeMode) return;
    haptic.select();
    const previous = themeMode;
    setThemeMode(mode);
    saveThemeMode(mode);
    if (!themeWouldChange(mode)) { theme.mode = mode; return; }
    const ok = await confirmDialog({
      title: theme.dark ? "Switch to light mode?" : "Switch to dark mode?",
      message: "EPE LAWA restarts for a moment to change its colours. Nothing you've saved is lost.",
      confirmLabel: "Restart now",
    });
    if (!ok) {
      setThemeMode(previous);
      saveThemeMode(previous);
      return;
    }
    try {
      await reloadAppAsync("Theme changed");
    } catch {
      showToast("Your choice is saved. Close and reopen EPE LAWA to see it.", { durationMs: 5000 });
    }
  };

  const takeTour = () => {
    haptic.select();
    router.navigate("/(tabs)/home" as Href);
    // Give Home a moment to settle so the tips point at the right places.
    setTimeout(() => useTour.getState().replay("app"), 500);
  };
  const checkUpdates = async () => {
    const decision = await useAppUpdate.getState().check({ manual: true });
    if (!decision) showToast("Could not check right now. Try again when you’re online.", { icon: "cloud-offline-outline" });
    else if (decision.kind === "none") showToast(`You have the newest version (${installedVersion}).`, { icon: "checkmark-circle-outline" });
  };

  const reportProblem = () => {
    const subject = encodeURIComponent(`EPE LAWA app feedback (v${APP_VERSION})`);
    const body = encodeURIComponent(`\n\n—\nApp version ${APP_VERSION} · ${Platform.OS} ${String(Platform.Version)}`);
    void Linking.openURL(`mailto:hello@epelawa.com?subject=${subject}&body=${body}`).catch(() => void openInApp(siteLink("/contact")));
  };

  const open = (path: string) => void openInApp(siteLink(path));
  const createdAt = session?.user.created_at ? new Date(session.user.created_at) : null;
  const memberSince = createdAt && !Number.isNaN(createdAt.getTime()) ? createdAt.toLocaleDateString("en-GB", { month: "long", year: "numeric" }) : null;

  return (
    <View style={styles.screen}>
      <DetailHeader title={section ? t(SETTINGS_SECTIONS.find((s) => s.id === section)?.title ?? "settings.title") : asTab ? "Me" : "Account"} back={!hub || !asTab} />
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + DETAIL_BAR_HEIGHT, paddingBottom: asTab ? tabPadding : insets.bottom + spacing.xxl }}>
        {hub ? (
        <View style={styles.pad}>
          {session ? (
            <LinearGradient colors={[...gradients.hero]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.profile}>
              <View style={styles.profileTop}>
                <Pressable onPress={() => router.push("/profile/edit")} accessibilityRole="button" accessibilityLabel="Change profile photo">
                  <Avatar name={memberName(session, profile)} uri={memberAvatarUrl(session, profile)} size={64} />
                </Pressable>
                <View style={styles.flex}>
                  <AppText variant="title" tone="inverse" numberOfLines={1}>
                    {memberName(session, profile)}
                  </AppText>
                  {profile?.handle ? (
                    <AppText variant="small" tone="inverseMuted">
                      @{profile.handle}
                    </AppText>
                  ) : null}
                  <AppText variant="caption" tone="inverseMuted" numberOfLines={1}>
                    {memberEmail(session)}
                  </AppText>
                </View>
                {profile?.is_verified ? <Badge label="Verified" tone="success" icon="checkmark-circle" /> : null}
              </View>
              <View style={styles.stats}>
                <Stat value={library.saved.length} label="Saved" onPress={() => router.push("/saved")} />
                <View style={styles.statRule} />
                <Stat value={library.recent.length} label="Read recently" onPress={() => router.push({ pathname: "/saved", params: { tab: "recent" } })} />
                <View style={styles.statRule} />
                <Stat value={memberSince ?? "—"} label="Member since" />
              </View>
              <Pressable onPress={() => router.push("/profile/edit")} accessibilityRole="button" style={styles.publicProfile}>
                <Ionicons name="create-outline" size={15} color={colors.white} />
                <AppText variant="small" tone="inverse" style={styles.bold}>
                  Edit photo, name and username
                </AppText>
              </Pressable>
            </LinearGradient>
          ) : (
            <View style={styles.guestCard}>
              <View style={styles.guestIcon}>
                <Ionicons name="person-circle-outline" size={30} color={colors.royalSteel} />
              </View>
              <AppText variant="title">You’re browsing as a guest</AppText>
              <AppText variant="small" tone="muted">
                Sign in to post in the Village Square and react to discussions. News, radio, the directory and your saved stories stay open to everyone.
              </AppText>
              <View style={styles.guestButtons}>
                <Button label="Sign in" onPress={() => router.push("/auth/sign-in")} style={styles.flex} />
                <Button label="Join free" variant="secondary" onPress={() => router.push("/auth/sign-up")} style={styles.flex} />
              </View>
            </View>
          )}
        </View>
        ) : null}

        {hub && session && adminAccess === "yes" ? (
          <Group label="Admin">
            <Row icon="shield-checkmark-outline" label="Switch to admin" note="Live studio, moderation, support and more" right={adminUnread > 0 ? <CountBadge count={adminUnread} /> : undefined} onPress={() => router.push("/admin")} />
            <Row
              icon="swap-horizontal-outline"
              label="Open in admin mode"
              note={startInAdmin ? "The app opens on the admin dashboard" : "The app opens on the member side (default)"}
              right={<Switch value={startInAdmin} onValueChange={(v) => { haptic.select(); setStartInAdmin(v); }} {...toggleColors} accessibilityLabel="Open in admin mode" />}
            />
          </Group>
        ) : null}

        {hub ? (
          <Group label={t("settings.title")}>
            {SETTINGS_SECTIONS.map((item) => (
              <Row key={item.id} icon={item.icon} label={t(item.title)} note={hubNote(item.id)} right={hubStatus(item.id)} onPress={() => router.push({ pathname: "/account", params: { section: item.id } } as Href)} />
            ))}
          </Group>
        ) : null}

        {show("account") && session ? (
          <Group label="Village Square">
            {profile?.handle ? <Row icon="person-circle-outline" label="Your public profile" note="What other members see, followers and who can message you" onPress={() => router.push(`/member/${profile.handle}` as Href)} /> : null}
            <Row icon="chatbubbles-outline" label="Chats" note="Your chats and groups in the Village Square" onPress={() => router.navigate("/(tabs)/square" as Href)} />
            <Row icon="qr-code-outline" label="My QR code" note="Friends scan it to add you. Your friends list is here too" onPress={() => router.push("/my-qr" as Href)} />
            <Row icon="key-outline" label="Chat devices" note="Approve new phones for encrypted chats" onPress={() => router.push("/chat-devices" as Href)} />
            <Row icon="notifications-outline" label="Notifications" note="Replies, followers, messages and review decisions — and what you get" right={unread > 0 ? <CountBadge count={unread} /> : undefined} onPress={() => router.push("/notifications" as Href)} />
            <Row icon="storefront-outline" label="Your businesses" note="Listings you added, their review status and any changes asked for" onPress={() => router.push("/my-businesses" as Href)} />
            <Row icon="bag-handle-outline" label="Your store" note="Sell products with prices; pay the monthly store fee" onPress={() => router.push("/my-store" as Href)} />
            <Row icon="cart-outline" label="Stores" note="Shop from businesses across Epe Division" onPress={() => router.push("/stores" as Href)} />
          </Group>
        ) : null}

        {show("appearance") ? (
        <Group label="Appearance">
          <View style={styles.textSize}>
            <View style={styles.textSizeHead}>
              <View style={styles.rowIcon}>
                <Ionicons name={theme.dark ? "moon-outline" : "sunny-outline"} size={18} color={colors.royalSteel} />
              </View>
              <View style={styles.flex}>
                <AppText variant="body">Dark mode</AppText>
                <AppText variant="caption">{themeMode === "system" ? "Follows your phone's light or dark setting" : themeMode === "dark" ? "Dark colours, easier on the eyes at night" : "Light colours"}</AppText>
              </View>
            </View>
            <View style={styles.segment} accessibilityRole="radiogroup" accessibilityLabel="Appearance">
              {THEME_MODES.map((mode) => {
                const selected = themeMode === mode.value;
                return (
                  <Pressable
                    key={mode.value}
                    onPress={() => void pickTheme(mode.value)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    accessibilityLabel={mode.label}
                    style={[styles.segmentItem, styles.segmentWide, selected && styles.segmentOn]}
                  >
                    <Ionicons name={mode.icon} size={16} color={selected ? colors.white : colors.heading} />
                    <AppText fixedSize style={{ fontSize: 14, fontWeight: "700", color: selected ? colors.white : colors.navy }}>{mode.label}</AppText>
                  </Pressable>
                );
              })}
            </View>
          </View>
          <View style={[styles.textSize, styles.divided]}>
            <View style={styles.textSizeHead}>
              <View style={styles.rowIcon}>
                <Ionicons name="text-outline" size={18} color={colors.royalSteel} />
              </View>
              <View style={styles.flex}>
                <AppText variant="body">Text size</AppText>
                <AppText variant="caption">{textScaleLabel(library.textScale)} · the whole app, saved on this phone</AppText>
              </View>
            </View>
            <View style={styles.segment} accessibilityRole="radiogroup">
              {TEXT_SCALES.map((scale) => {
                const selected = library.textScale === scale;
                return (
                  <Pressable
                    key={scale}
                    onPress={() => {
                      haptic.select();
                      library.setTextScale(scale);
                    }}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    accessibilityLabel={textScaleLabel(scale)}
                    style={[styles.segmentItem, selected && styles.segmentOn]}
                  >
                    <AppText fixedSize style={{ fontSize: Math.round(15 * scale), fontWeight: "700", color: selected ? colors.white : colors.navy }}>Aa</AppText>
                  </Pressable>
                );
              })}
            </View>
            {/* Live preview: AppText already applies the chosen size. */}
            <View style={styles.preview} accessibilityLabel="Text size preview">
              <AppText variant="title">Epe fish market</AppText>
              <AppText variant="body">The market opens early on Saturdays, when the boats return from the lagoon.</AppText>
              <AppText variant="caption">Applies to Home, News, Square, Discover, Radio, Itan Ilu Mi, listings, Map, settings and admin. Your phone’s own font size is respected too.</AppText>
            </View>
          </View>
          <Row
            icon="image-outline"
            label="Branded screenshots"
            note={Platform.OS === "android" && Number(Platform.Version) < 34 ? "Needs Android 14 or newer" : "After a screenshot, offer a version framed with the EPE LAWA look"}
            right={<Switch value={brandedScreenshots} onValueChange={(v) => { haptic.select(); setBrandedScreenshots(v); }} {...toggleColors} accessibilityLabel="Branded screenshots" />}
          />
        </Group>
        ) : null}

        {show("account") ? (
        <Group label="Your library">
          <Row icon="bookmark-outline" label="Saved stories" note={library.saved.length ? `${library.saved.length} saved on this phone` : "Tap the bookmark on any story"} onPress={() => router.push("/saved")} />
          <Row icon="time-outline" label="Reading history" note={library.recent.length ? `${library.recent.length} recent stories` : "Stories you open appear here"} onPress={() => router.push({ pathname: "/saved", params: { tab: "recent" } })} />
          <Row icon="heart-outline" label="Favourite businesses" note={favourites ? `${favourites} saved on this phone · open offline` : "Tap the heart on any business"} onPress={() => router.push("/favourites" as Href)} />
          <Row
            icon="flame-outline"
            label={readStreak > 1 ? `${readStreak}-day reading streak` : readStreak === 1 ? "You read today" : "Start a reading streak"}
            note={weekDays ? `Read on ${weekDays} of the last 7 days · kept only on this phone` : "Open a story a day to build your streak"}
          />
        </Group>
        ) : null}

        {show("account") && session ? (
          <Group label="Your data">
            <DownloadDataRow />
            <Row icon="trash-outline" label="Delete account" note="Permanently remove your account — see exactly what goes first" tone="danger" onPress={() => router.push("/security/delete-account")} />
          </Group>
        ) : null}

        {show("appearance") ? (
        <Group label="Navigation and gestures">
          <Row icon="apps-outline" label="Customize the bottom bar" note="Choose which sections sit in the bar and which go in More" onPress={() => router.push("/settings-navigation" as Href)} />
          <Row
            icon="swap-horizontal-outline"
            label="Swipe between sections"
            note="Swipe left or right to move between the sections, in the order of your bottom bar"
            right={<Switch value={swipeSections} onValueChange={(v) => { haptic.select(); setGesture("sections", v); }} {...toggleColors} accessibilityLabel="Swipe between sections" />}
          />
          <Row
            icon="albums-outline"
            label="Swipe between tabs inside sections"
            note="Move between tabs and filters, like news sections or listing stages, with a swipe"
            right={<Switch value={swipeTabs} onValueChange={(v) => { haptic.select(); setGesture("subTabs", v); }} {...toggleColors} accessibilityLabel="Swipe between tabs inside sections" />}
          />
          <Row
            icon="pulse-outline"
            label="Haptic feedback on swipe"
            note="A light tick when a swipe lands on a new page"
            right={<Switch value={swipeHaptics} onValueChange={(v) => { if (v) haptic.select(); setGesture("haptics", v); }} {...toggleColors} accessibilityLabel="Haptic feedback on swipe" />}
          />
          <Row icon="hand-left-outline" label="Take the app tour" note="Short tips that point out each part of the app" onPress={takeTour} />
        </Group>
        ) : null}

        {show("storage") ? (
        <Group label="Data and storage">
          <Row
            icon="cellular-outline"
            label="Data saver"
            note={dataSaver ? "On: smaller pictures, no video playing by itself, lower radio and live quality" : saverNow ? "On by itself while you use mobile data" : "Off: full-quality pictures and video"}
            right={<Switch value={dataSaver} onValueChange={(v) => { haptic.select(); setDataSaver(v); }} {...toggleColors} accessibilityLabel="Data saver" />}
          />
          <Row icon="stats-chart-outline" label="Data usage" note="News, live video, radio and downloads — by day and month" onPress={() => router.push("/data-usage")} />
          <StorageRows onClear={freeSpace} />
        </Group>
        ) : null}

        {show("storage") ? <ChatBackupGroup /> : null}

        {show("notifications") ? (
        <Group label="Notifications">
          <Row
            icon="notifications-outline"
            label="Push notifications"
            note={pushActive(notifications) ? "On for this phone" : notifications.enabled ? "Blocked in your phone settings" : "Off"}
            right={<Switch value={notifications.enabled} onValueChange={(v) => void toggleAll(v)} {...toggleColors} accessibilityLabel="Push notifications" />}
          />
          {/* Topics only mean something while push is on: show them off and greyed until it is (the saved choice is kept). */}
          <View style={!notifications.enabled ? styles.topicsOff : undefined}>
            <Row
              icon="newspaper-outline"
              label="News alerts"
              note={notifications.enabled ? "Breaking and important stories" : "Turn on push notifications first"}
              right={<Switch value={notifications.enabled && notifications.topics.news} disabled={!notifications.enabled} onValueChange={(v) => void setTopic("news", v)} {...toggleColors} accessibilityLabel="News alerts" />}
            />
            <Row
              icon="radio-outline"
              label="Radio reminders"
              note={notifications.enabled ? "When programmes go on air" : "Turn on push notifications first"}
              right={<Switch value={notifications.enabled && notifications.topics.radio} disabled={!notifications.enabled} onValueChange={(v) => void setTopic("radio", v)} {...toggleColors} accessibilityLabel="Radio reminders" />}
            />
          </View>
          {session ? <Row icon="chatbubbles-outline" label="Chats, replies and reviews" note="Messages, @mentions, followers and review decisions — in the app and as alerts" onPress={() => router.push({ pathname: "/notifications", params: { tab: "settings" } } as Href)} /> : null}
          <UpdateNoticesRow />
          <Row icon="flask-outline" label="Send a test alert" note={testNote ?? "Check that this phone shows EPE LAWA alerts"} onPress={() => void testAlert()} />
          <Row icon="settings-outline" label="Phone notification settings" onPress={() => void Linking.openSettings()} />
        </Group>
        ) : null}

        {show("privacy") && session ? (
          <Group label="Chat privacy">
            <Row icon="eye-outline" label="Last seen, online and read receipts" note="Who sees your last seen, online, photo and about; “Seen” ticks; typing; who can add or message you" onPress={() => router.push("/chat-privacy" as Href)} />
            <Row icon="mail-outline" label="Birthday and check-in emails" note="Private month/day and separate optional email preferences" onPress={() => router.push("/communication-preferences" as Href)} />
          </Group>
        ) : null}

        {show("privacy") ? (
          <Group label="App lock">
            <AppLockRows />
          </Group>
        ) : null}

        {show("privacy") && session ? (
          <Group label="Security">
            <Row icon="key-outline" label="Change password" note="Signs out your other devices" onPress={() => router.push("/security/change-password")} />
            <Row icon="finger-print-outline" label="Forget saved sign-in" note="Stop filling in your email and password on this phone" onPress={() => void confirmForgetLogin()} />
            <Row icon="ban-outline" label="Blocked members" note="People you blocked in the Village Square" onPress={() => router.push("/security/blocked-members")} />
            <Row icon="phone-portrait-outline" label="Active devices" note="Phones signed in to your account — sign one out remotely" onPress={() => router.push("/security/devices" as Href)} />
            <Row icon="key-outline" label="Chat devices" note="Phones that can open your chats. Remove one you don't know" onPress={() => router.push("/chat-devices" as Href)} />
            <Row icon="log-out-outline" label="Sign out everywhere" note="Every phone and browser, including this one" onPress={confirmSignOutEverywhere} />
          </Group>
        ) : null}

        {show("about") ? (
        <Group label="EPE LAWA">
          <Row icon="medkit-outline" label="Emergency help" note="Call 112 or 767, send your location, find the nearest hospital" onPress={() => router.push("/emergency")} />
          <Row icon="videocam-outline" label="EPE LAWA Live" note="Live broadcasts and breaking headlines" onPress={() => router.push("/live")} />
          <Row icon="share-social-outline" label="Share the app" note="Invite friends and family" onPress={shareApp} />
          <Row icon="cloud-download-outline" label="Check for updates" note={updateReady ? `A new version is ready · you have ${installedVersion}` : `You have version ${installedVersion}`} right={updateReady ? <CountBadge count={1} /> : undefined} onPress={() => void checkUpdates()} />
          {/* iPhones update from the App Store by themselves; "Update automatically" is Android's Google Play helper. */}
          {Platform.OS === "android" ? <AutoUpdateRow onOpenStore={() => void openStore(useAppUpdate.getState().settings?.iosUrl ?? "")} /> : null}
          <Row icon="star-outline" label={Platform.OS === "ios" ? "Rate on the App Store" : "Rate on Google Play"} note="It helps more people find EPE LAWA" onPress={rateApp} />
          <Row icon="sparkles-outline" label="What’s new" note="Read the release history for this app" onPress={() => router.push("/whats-new" as Href)} />
          <Row icon="pulse-outline" label="Diagnostics & recovery" note="Check this phone and refresh eligible reads without resetting saved data" onPress={() => router.push("/diagnostics" as Href)} />
          <Row icon="help-buoy-outline" label="Help & Support" note={session ? "Ask for help, send photos and follow your tickets" : "Sign in to open a support ticket"} onPress={() => router.push((session ? "/support-tickets" : "/auth/sign-in") as Href)} />
          <Row icon="chatbubble-ellipses-outline" label="Send feedback or report a problem" onPress={reportProblem} />
          <Row icon="globe-outline" label="Visit epelawa.com" onPress={() => open("/")} />
          <Row icon="mail-outline" label="Contact the newsroom" onPress={() => open("/contact")} />
          <Row icon="information-circle-outline" label="About EPE LAWA" onPress={() => router.push("/legal/about")} />
          <Row icon="people-outline" label="Community guidelines" onPress={() => router.push("/legal/guidelines")} />
          <Row icon="document-text-outline" label="Terms of use" onPress={() => router.push("/legal/terms")} />
          <Row icon="shield-checkmark-outline" label="Privacy policy" onPress={() => router.push("/legal/privacy")} />
          <Row icon="shield-outline" label="Child safety" onPress={() => open("/child-safety")} />
        </Group>
        ) : null}

        {hub && session ? (
          <View style={styles.pad}>
            <Button label="Sign out" icon="log-out-outline" variant="secondary" onPress={confirmSignOut} fullWidth />
          </View>
        ) : null}

        {/* Long press: this build's signing fingerprint, for setting up Google sign-in. */}
        {hub || show("about") ? (
        <Pressable onLongPress={Platform.OS === "android" ? () => void showSignature() : undefined} accessibilityHint="Long press to show this app's signing fingerprint">
          <AppText variant="caption" style={styles.version}>
            EPE LAWA · Version {installedVersion}
          </AppText>
        </Pressable>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  topicsOff: { opacity: 0.5 },
  screen: { flex: 1, backgroundColor: colors.cloud },
  flex: { flex: 1 },
  bold: { fontWeight: "700" },
  pressed: { opacity: 0.85 },
  pad: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg },
  profile: { padding: spacing.lg, borderRadius: radius.xl, gap: spacing.md },
  profileTop: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  stats: { flexDirection: "row", alignItems: "center", backgroundColor: "rgba(255,255,255,0.1)", borderRadius: radius.lg, paddingVertical: spacing.sm },
  stat: { flex: 1, alignItems: "center", gap: 2, paddingHorizontal: spacing.xs },
  statRule: { width: StyleSheet.hairlineWidth, alignSelf: "stretch", backgroundColor: "rgba(255,255,255,0.25)" },
  publicProfile: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", minHeight: 32 },
  guestCard: { backgroundColor: colors.surface, borderRadius: radius.xl, padding: spacing.lg, gap: spacing.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  guestIcon: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.mist, alignItems: "center", justifyContent: "center" },
  guestButtons: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm },
  groupLabel: { paddingHorizontal: spacing.lg, marginTop: spacing.xl, marginBottom: spacing.sm },
  group: { marginHorizontal: spacing.lg, backgroundColor: colors.surface, borderRadius: radius.lg, overflow: "hidden", borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.md, paddingVertical: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
  rowIcon: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.mist, alignItems: "center", justifyContent: "center" },
  rowIconDanger: { backgroundColor: colors.dangerSoft },
  textSize: { padding: spacing.md, gap: spacing.md },
  preview: { gap: spacing.xs, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.cloud },
  textSizeHead: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  segment: { flexDirection: "row", backgroundColor: colors.mist, borderRadius: radius.pill, padding: 4, gap: 4 },
  segmentItem: { flex: 1, height: 40, borderRadius: radius.pill, alignItems: "center", justifyContent: "center" },
  segmentOn: { backgroundColor: colors.navy },
  segmentWide: { flexDirection: "row", gap: 6 },
  divided: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  version: { textAlign: "center", marginTop: spacing.xl },
});

export { RouteErrorBoundary as ErrorBoundary } from "../src/components/ui/route-error";
