import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { AccessibilityInfo, StyleSheet, View, useWindowDimensions } from "react-native";
import { contentFrame } from "../src/lib/content-frame";
import { QueryClientProvider } from "@tanstack/react-query";
import { Stack, usePathname, useRootNavigationState } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { initialWindowMetrics, SafeAreaProvider } from "react-native-safe-area-context";
import { colors } from "../src/theme";
import { queryClient } from "../src/lib/query-client";
import { fetchHomeLatest } from "../src/features/home/queries";
import { ErrorBoundary } from "../src/components/ui/error-boundary";
import { OfflineBanner } from "../src/components/ui/offline-banner";
import { MiniPlayer } from "../src/components/ui/mini-player";
import { BlurTargetView } from "expo-blur";
import { GlassTargetContext } from "../src/components/ui/glass";
import { AnimatedSplash } from "../src/components/ui/animated-splash";
import { useLaunch } from "../src/lib/launch";
import { StatusBarScrim } from "../src/components/ui/status-bar-scrim";
import { NotificationPrompt } from "../src/components/ui/notification-prompt";
import { AppUpdatePrompt } from "../src/features/app-update/update-prompt";
import { BrandedScreenshot } from "../src/features/screenshot/branded-screenshot";
import { CoachTour } from "../src/features/tour/coach-tour";
import { useSessionBootstrap } from "../src/hooks/use-session-bootstrap";
import { usePushRegistration } from "../src/hooks/use-push-registration";
import { usePrivateCache } from "../src/hooks/use-private-cache";
import { watchBattery } from "../src/lib/battery";
import { enforceCacheLimit, watchCache } from "../src/lib/cache-manager";
import { useLocale } from "../src/lib/i18n";
import { AppLockGate } from "../src/features/security/app-lock-gate";
import { useAppLock } from "../src/features/security/app-lock";
import { useBackupSchedule } from "../src/features/chat/backup-schedule";
import { useEnvelopeResender, usePendingPhone } from "../src/features/chat/resend-schedule";
import { useUnreadSync } from "../src/features/notifications/unread";
import { useLibrary } from "../src/features/library/store";
import { useRadioStore } from "../src/features/radio/store";
import { AdminLaunch } from "../src/features/admin/launch";
import { persistOfflineCache, restoreOfflineCache } from "../src/lib/offline-cache";
import { usePrefs } from "../src/features/library/prefs";
import { wireDataSaver } from "../src/features/data/saver";
import { startDataMeter } from "../src/features/data/meter";
// Registers the journey's background-location task before anything can start it.
import { cleanUpJourneyOnLaunch } from "../src/features/journey/store";
import { DialogHost } from "../src/components/ui/dialog";
import { ShareSheetHost } from "../src/components/ui/share-sheet";
import { withTimeout } from "../src/lib/with-timeout";
import { setNavigationReady } from "../src/lib/pending-navigation";
import { installCrashGuard, markAppStarted } from "../src/lib/crash-guard";
import { setReportScreen, startErrorReporting } from "../src/lib/error-reporter";
import { startNativeMonitoring } from "../src/lib/native-monitoring";
import { applyScrollFeel } from "../src/lib/scroll-feel";

applyScrollFeel();

/**
 * Offline mode: restore the last snapshot before the first screen renders, so
 * news and home open with what the reader saw last even with no signal. The
 * snapshot is restored once, then kept fresh in the background.
 */
function useOfflineCache(): boolean {
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    let stop: (() => void) | null = null;
    let cancelled = false;
    const restore = new AbortController();
    // A slow disk must never hold the launch: 2.5 s at most, then carry on.
    void withTimeout(restoreOfflineCache(queryClient, restore.signal), 2500, false)
      .finally(() => {
        restore.abort(); // A timed-out native read must not hydrate after launch.
        if (cancelled) return;
        setRestored(true);
        stop = persistOfflineCache(queryClient);
      });
    return () => {
      cancelled = true;
      restore.abort();
      stop?.();
    };
  }, []);
  return restored;
}

// Keep the app open on stray JS errors once it has started (see crash-guard).
installCrashGuard();
void startNativeMonitoring();
// Send a short, anonymous copy of errors to the owner (Admin → App problems).
startErrorReporting();
// A journey from a killed session must not leave its notification behind.
void cleanUpJourneyOnLaunch();

// Keep the native splash up until the animated one is painted on top of it.
void SplashScreen.preventAutoHideAsync().catch(() => undefined);

/** Longest the launch animation waits for first data before revealing the app anyway. */
const FIRST_DATA_BUDGET_MS = 1800;

function useFirstData(sessionReady: boolean): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!sessionReady) return;
    let done = false;
    const finish = () => {
      if (!done) {
        done = true;
        setReady(true);
      }
    };
    // Warm Home's lead section so the first screen paints with content;
    // failures are fine — Home shows its own honest state.
    queryClient.prefetchQuery({ queryKey: ["home", "latest"], queryFn: () => fetchHomeLatest() }).finally(finish);
    const timer = setTimeout(finish, FIRST_DATA_BUDGET_MS);
    return () => clearTimeout(timer);
  }, [sessionReady]);
  return ready;
}

/** Last line of defence: whatever happens, the app opens within this time. */
const LAUNCH_WATCHDOG_MS = 7000;

function useWatchdog(ms: number): boolean {
  const [fired, setFired] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setFired(true), ms);
    return () => clearTimeout(timer);
  }, [ms]);
  return fired;
}

function AppShell({ children }: { children: ReactNode }) {
  const cacheRestored = useOfflineCache();
  const watchdog = useWatchdog(LAUNCH_WATCHDOG_MS);
  const bootstrapped = useSessionBootstrap();
  const sessionReady = (bootstrapped && cacheRestored) || watchdog;
  const dataReady = useFirstData(sessionReady) || watchdog;
  const [splashDone, setSplashDone] = useState(false);
  const navigationState = useRootNavigationState();
  const pathname = usePathname();
  useEffect(() => setReportScreen(pathname ?? null), [pathname]);
  const navigatorMounted = sessionReady && Boolean(navigationState?.key);

  // Replay a notification tap / deep link once the screens exist.
  useEffect(() => {
    setNavigationReady(navigatorMounted);
    return () => setNavigationReady(false);
  }, [navigatorMounted]);
  const [reduceMotion, setReduceMotion] = useState(false);
  usePushRegistration();
  // Your chats, notifications and profile from the sealed on-phone cache (signed in only).
  usePrivateCache();
  // Automatic encrypted chat backups (daily / weekly, Settings → Storage & Data).
  useBackupSchedule();
  // Messages others are waiting for (sent before their phone was set up): seal them again.
  useEnvelopeResender();
  usePendingPhone();
  // Live unread counts (bell, Me, Admin) and the app-icon badge.
  useUnreadSync();

  useEffect(() => {
    // On-phone library (saved stories, history, text size) and the last radio station.
    void useLibrary.getState().load();
    // App lock settings are read during the splash, so the lock is up before anything personal shows.
    void useAppLock.getState().load();
    void usePrefs.getState().load().then(() => {
      wireDataSaver();
      // Low battery joins Data Saver (unless "Save battery" is off).
      watchBattery();
      // Keep the cache under the Storage & Data limit (oldest unused first), well after launch.
      setTimeout(() => void enforceCacheLimit().catch(() => undefined), 30_000);
      // …and again when the app is put away; low memory lets go of pictures and chat copies held in memory.
      watchCache(() => void import("../src/features/chat/snapshot").then(async ({ trimSnapshots }) => {
        const { activeChat } = await import("../src/features/chat/active-chat");
        trimSnapshots(activeChat());
      }).catch(() => undefined));
    });
    void useLocale.getState().load();
    void startDataMeter();
    void useRadioStore.getState().restore();
  }, []);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then(setReduceMotion)
      .catch(() => undefined);
  }, []);

  return (
    <View style={styles.root}>
      {sessionReady ? children : null}
      {sessionReady ? <AdminLaunch /> : null}
      {splashDone ? <NotificationPrompt /> : null}
      {/* After the splash: the update popup, then the one-time pointing tour (never stacked). */}
      {splashDone && sessionReady ? <AppUpdatePrompt /> : null}
      {splashDone ? <BrandedScreenshot /> : null}
      {splashDone && sessionReady ? <CoachTour /> : null}
      <DialogHost />
      <ShareSheetHost />
      {/* Optional app lock (PIN or fingerprint/face): covers everything once the splash is gone. */}
      {splashDone && sessionReady ? <AppLockGate /> : null}
      {splashDone ? null : <AnimatedSplash ready={sessionReady && dataReady} reduceMotion={reduceMotion} onFinish={() => {
            markAppStarted();
            setSplashDone(true);
            useLaunch.getState().finishSplash();
          }} />}
      {/* Last child: the navy status-bar band sits above every screen and the splash. */}
      <StatusBarScrim launching={!splashDone} />
    </View>
  );
}

export default function RootLayout() {
  // The app content is the blur source for the frosted radio player (Android 12+; iOS blurs natively).
  const glassTarget = useRef<ComponentRef<typeof View>>(null);
  // Tablets / wide landscape: pushed screens sit in a centred reading column (phones: full width).
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const { gutter } = contentFrame(windowWidth, 0, windowHeight);
  return (
    <GestureHandlerRootView style={styles.flex}>
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <AppShell>
            <GlassTargetContext.Provider value={glassTarget}>
              <BlurTargetView ref={glassTarget} style={styles.flex}>
                <Stack
                  screenOptions={{
                    headerShown: false,
                    contentStyle: { backgroundColor: colors.cloud, paddingHorizontal: gutter },
                    // iOS-style push with a parallax slide and full-screen back swipe on both platforms.
                    animation: "ios_from_right",
                    gestureEnabled: true,
                    fullScreenGestureEnabled: true,
                    animationDuration: 320,
                  }}
                >
                  {/* The sections place their own column beside the side rail. */}
                  <Stack.Screen name="(tabs)" options={{ contentStyle: { backgroundColor: colors.cloud } }} />
                  <Stack.Screen name="index" />
                  <Stack.Screen name="article/[slug]" />
                  <Stack.Screen name="business/submit" options={{ animation: "slide_from_bottom" }} />
                  <Stack.Screen name="business/[slug]" />
                  <Stack.Screen name="person/[slug]" />
                  <Stack.Screen name="member/[slug]" />
                  <Stack.Screen name="member/connections" />
                  <Stack.Screen name="chats/[id]" />
                  <Stack.Screen name="chat-info/[id]" />
                  <Stack.Screen name="chat-new" options={{ animation: "slide_from_bottom" }} />
                  <Stack.Screen name="chat-join/[code]" />
                  <Stack.Screen name="chat-search" />
                  <Stack.Screen name="chat-safety/[user]" />
                  <Stack.Screen name="chat-devices" />
                  <Stack.Screen name="chat-privacy" />
                  <Stack.Screen name="communication-preferences" />
                  <Stack.Screen name="settings-navigation" />
                  <Stack.Screen name="diagnostics" />
                  <Stack.Screen name="whats-new" />
                  {/* Map pans must never read as "go back": back is the edge swipe or the back button. */}
                  <Stack.Screen name="map-ai/index" options={{ fullScreenGestureEnabled: false }} />
                  <Stack.Screen name="account" />
                  <Stack.Screen name="auth/sign-in" options={{ animation: "slide_from_bottom" }} />
                  <Stack.Screen name="auth/sign-up" />
                  <Stack.Screen name="auth/forgot-password" />
                  <Stack.Screen name="security/change-password" />
                  <Stack.Screen name="security/delete-account" />
                  <Stack.Screen name="security/blocked-members" />
                  <Stack.Screen name="saved" />
                  <Stack.Screen name="legal/[page]" />
                  <Stack.Screen name="auth/callback" options={{ animation: "fade" }} />
                  <Stack.Screen name="profile/edit" />
                  <Stack.Screen name="weather" />
                  <Stack.Screen name="live" options={{ fullScreenGestureEnabled: false }} />
                  <Stack.Screen name="past-shows" />
                  <Stack.Screen name="data-usage" />
                  <Stack.Screen name="emergency" />
                  <Stack.Screen name="admin" />
                  <Stack.Screen name="+not-found" />
                </Stack>
              </BlurTargetView>
              <MiniPlayer />
            </GlassTargetContext.Provider>
            <OfflineBanner />
          </AppShell>
        </QueryClientProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.cloud },
  flex: { flex: 1 },
});
