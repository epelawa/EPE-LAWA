/**
 * Google sign-in return address (epelawa://auth/callback). Usually the
 * browser tab hands the result straight back to signInWithGoogle; when
 * Android delivers it as a link instead, this screen finishes the sign-in.
 */
import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { router, useGlobalSearchParams } from "expo-router";
import { colors, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { completeGoogleRedirect } from "../../src/features/auth/google";
import { toAppError } from "../../src/lib/errors";
import { withDeadline } from "../../src/lib/with-timeout";

/** Plain words for every way the return from Google can end (no codes or technical text). */
function problemText(error: unknown, cancelled: boolean): string {
  if (cancelled) return "You closed Google sign-in before it finished. You can try again or use your email instead.";
  const kind = toAppError(error, "google_redirect").kind;
  if (kind === "offline") return "Your phone lost its connection while signing in. Check your signal and try again.";
  if (kind === "timeout") return "Google took too long to answer. Please try again.";
  return "Google didn't confirm your sign-in this time. Please try again, or sign in with your email.";
}
import { useAuth } from "../../src/stores/auth";

export default function AuthCallback() {
  const params = useGlobalSearchParams<{ code?: string; error?: string; error_description?: string }>();
  const consumePendingIntent = useAuth((s) => s.consumePendingIntent);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    const query = [params.code ? `code=${encodeURIComponent(params.code)}` : "", params.error ? `error=${encodeURIComponent(params.error)}` : "", params.error_description ? `error_description=${encodeURIComponent(params.error_description)}` : ""].filter(Boolean).join("&");
    const cancelled = params.error === "access_denied";
    withDeadline(completeGoogleRedirect(`epelawa://auth/callback?${query}`), 20_000, "google_redirect")
      .then((success) => {
        if (!success) throw new Error("not completed");
        const intent = consumePendingIntent();
        router.replace((intent ?? "/(tabs)/home") as never);
      })
      .catch((cause: unknown) => setProblem(problemText(cause, cancelled)));
  }, [params.code, params.error, params.error_description]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <View style={styles.screen}>
      {problem ? (
        <>
          <AppText variant="title" style={styles.center}>
            Sign-in didn’t finish
          </AppText>
          <AppText variant="body" tone="soft" style={styles.center}>
            {problem}
          </AppText>
          <Button label="Try again" icon="refresh" onPress={() => router.replace("/auth/sign-in")} />
        </>
      ) : (
        <>
          <ActivityIndicator color={colors.royalSteel} size="large" />
          <AppText variant="body" tone="soft">
            Signing you in…
          </AppText>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.md, padding: spacing.xl, backgroundColor: colors.cloud },
  center: { textAlign: "center" },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
