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
import { errorMessage } from "../../src/lib/errors";
import { useAuth } from "../../src/stores/auth";

export default function AuthCallback() {
  const params = useGlobalSearchParams<{ code?: string; error?: string; error_description?: string }>();
  const consumePendingIntent = useAuth((s) => s.consumePendingIntent);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    const query = [params.code ? `code=${encodeURIComponent(params.code)}` : "", params.error ? `error=${encodeURIComponent(params.error)}` : "", params.error_description ? `error_description=${encodeURIComponent(params.error_description)}` : ""].filter(Boolean).join("&");
    completeGoogleRedirect(`epelawa://auth/callback?${query}`)
      .then((success) => {
        if (!success) throw new Error("Google sign-in did not complete.");
        const intent = consumePendingIntent();
        router.replace((intent ?? "/(tabs)/home") as never);
      })
      .catch((cause) => setProblem(errorMessage(cause)));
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
          <Button label="Back to sign in" onPress={() => router.replace("/auth/sign-in")} />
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
