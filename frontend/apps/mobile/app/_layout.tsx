import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { colors } from "../src/theme";
import { ErrorBoundary } from "../src/components/ui/error-boundary";
import { OfflineBanner } from "../src/components/ui/offline-banner";
import { MiniPlayer } from "../src/components/ui/mini-player";
import { NotificationPermissionOverlay } from "../src/components/ui/notification-permission-overlay";
import { useSessionBootstrap } from "../src/hooks/use-session-bootstrap";
import { usePushRegistration } from "../src/hooks/use-push-registration";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 60_000, retry: 2, refetchOnWindowFocus: false },
  },
});

function Gate({ children }: { children: React.ReactNode }) {
  const ready = useSessionBootstrap();
  usePushRegistration();
  if (!ready) return null;
  return <>{children}</>;
}

export default function RootLayout() {
  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <Gate>
            <OfflineBanner />
            <Stack
              screenOptions={{
                headerStyle: { backgroundColor: colors.navy },
                headerTintColor: colors.cloud,
                headerTitleStyle: { fontWeight: "700" },
              }}
            >
              <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
              <Stack.Screen name="map-ai/index" options={{ title: "Find Your Way" }} />
            </Stack>
            <MiniPlayer />
            <NotificationPermissionOverlay />
          </Gate>
        </QueryClientProvider>
        <StatusBar style="light" />
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}
