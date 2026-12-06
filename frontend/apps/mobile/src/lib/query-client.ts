/**
 * The app-wide React Query client.
 *
 * - Online state follows NetInfo, so queries pause while the phone is offline
 *   and resume by themselves when it reconnects (no error spam on a bus ride).
 * - Focus follows AppState: returning to the app refreshes stale screens.
 * - Retries only happen when they can help (offline/timeout/5xx), with
 *   exponential backoff; permission, not-found and input errors fail fast.
 * - An expired session is refreshed once instead of breaking every screen.
 */
import NetInfo from "@react-native-community/netinfo";
import { focusManager, onlineManager, QueryCache, QueryClient } from "@tanstack/react-query";
import { AppState, Platform, type AppStateStatus } from "react-native";
import { isRetryable, toAppError } from "./errors";

onlineManager.setEventListener((setOnline) =>
  NetInfo.addEventListener((state) => {
    setOnline(state.isConnected !== false && state.isInternetReachable !== false);
  }),
);

function onAppStateChange(status: AppStateStatus) {
  if (Platform.OS !== "web") focusManager.setFocused(status === "active");
  // Story views read offline or not yet sent go out when the app is back in front.
  if (status === "active") void import("../features/news/comments").then(({ flushViews }) => flushViews()).catch(() => undefined);
}
AppState.addEventListener("change", onAppStateChange);

let refreshing: Promise<void> | null = null;

/** One shared session refresh for a burst of auth failures. */
function refreshSessionOnce(): Promise<void> {
  if (!refreshing) {
    refreshing = (async () => {
      const { supabase } = await import("./supabase");
      const auth = supabase().auth;
      const { error } = await auth.refreshSession();
      // A revoked/invalid refresh token: drop the dead session so public
      // reads continue as a guest instead of failing with 401 forever.
      if (error && toAppError(error).kind === "auth") await auth.signOut({ scope: "local" });
    })()
      .catch(() => undefined)
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error) => {
      if (toAppError(error).kind === "auth") void refreshSessionOnce();
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 2 * 60 * 1000,
      // Kept for a day so the offline snapshot (src/lib/offline-cache.ts) still has
      // the last news/home data to restore after a restart with no signal.
      gcTime: 24 * 60 * 60 * 1000,
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      retry: (failureCount, error) => {
        const kind = toAppError(error).kind;
        if (kind === "auth") return failureCount < 1;
        return isRetryable(error) && failureCount < 3;
      },
      retryDelay: (attempt) => Math.min(8_000, 800 * 2 ** attempt),
    },
    mutations: {
      retry: false,
    },
  },
});
