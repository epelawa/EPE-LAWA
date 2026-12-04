import { useEffect, useState, type ReactNode } from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";
import { QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { colors } from "../src/theme";
import { queryClient } from "../src/lib/query-client";
import { fetchHomeLatest } from "../src/features/home/queries";
import { ErrorBoundary } from "../src/components/ui/error-boundary";
import { OfflineBanner } from "../src/components/ui/offline-banner";
import { MiniPlayer } from "../src/components/ui/mini-player";
import { AnimatedSplash } from "../src/components/ui/animated-splash";
import { StatusBarScrim } from "../src/components/ui/status-bar-scrim";
import { NotificationPrompt } from "../src/components/ui/notification-prompt";
import { useSessionBootstrap } from "../src/hooks/use-session-bootstrap";
import { usePushRegistration } from "../src/hooks/use-push-registration";
import { useLibrary } from "../src/features/library/store";
import { useRadioStore } from "../src/features/radio/store";

// Keep the native splash up until the animated one is painted on top of it.
void SplashScreen.preventAutoHideAsync().catch(() => undefined);

/** Longest the launch animation waits for first data before revealing the app anyway. */
const FIRST_DATA_BUDGET_MS = 2600;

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

function AppShell({ children }: { children: ReactNode }) {
  const sessionReady = useSessionBootstrap();
  const dataReady = useFirstData(sessionReady);
  const [splashDone, setSplashDone] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  usePushRegistration();

  useEffect(() => {
    // On-phone library (saved stories, history, text size) and the last radio station.
    void useLibrary.getState().load();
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
      {splashDone ? <NotificationPrompt /> : null}
      {splashDone ? null : <AnimatedSplash ready={sessionReady && dataReady} reduceMotion={reduceMotion} onFinish={() => setSplashDone(true)} />}
      {/* Last child: the navy status-bar band sits above every screen and the splash. */}
      <StatusBarScrim />
    </View>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <AppShell>
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: colors.cloud },
                animation: "slide_from_right",
              }}
            >
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="index" />
              <Stack.Screen name="article/[slug]" />
              <Stack.Screen name="thread/[slug]" />
              <Stack.Screen name="business/[slug]" />
              <Stack.Screen name="person/[slug]" />
              <Stack.Screen name="new-thread" options={{ animation: "slide_from_bottom" }} />
              <Stack.Screen name="map-ai/index" />
              <Stack.Screen name="account" />
              <Stack.Screen name="auth/sign-in" options={{ animation: "slide_from_bottom" }} />
              <Stack.Screen name="auth/sign-up" />
              <Stack.Screen name="auth/forgot-password" />
              <Stack.Screen name="security/change-password" />
              <Stack.Screen name="security/delete-account" />
              <Stack.Screen name="saved" />
              <Stack.Screen name="+not-found" />
            </Stack>
            <MiniPlayer />
            <OfflineBanner />
          </AppShell>
        </QueryClientProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.cloud },
});
