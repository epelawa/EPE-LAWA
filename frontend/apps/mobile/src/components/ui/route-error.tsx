/**
 * Per-screen error boundary (Expo Router picks up `export { RouteErrorBoundary
 * as ErrorBoundary }` from a route file). A crash inside one screen shows a
 * calm "try again / go home" card in that screen only — tabs, the radio
 * mini-player and the rest of the app keep working.
 */
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { router, type ErrorBoundaryProps } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, spacing } from "../../theme";
import { AppText } from "./text";
import { Button } from "./button";
import { reportError } from "../../lib/crash-guard";
import { RECOVERY_COPY, recoverPublicReads } from "../../lib/recovery";

export function RouteErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const insets = useSafeAreaInsets();
  useEffect(() => reportError(error, "route"), [error]);
  const [busy, setBusy] = useState(false);
  const [gaveUp, setGaveUp] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Retry public reads in place; never restart unrelated drafts or writes.
  async function onRetry() {
    setBusy(true);
    setNotice(null);
    const result = await recoverPublicReads();
    setBusy(false);
    if (result === "gave-up") setGaveUp(true);
    else if (result === "busy" || result === "incomplete") setNotice(RECOVERY_COPY[result]);
    else { try { await retry(); } catch { setGaveUp(true); } }
  }
  return (
    <View style={[styles.wrap, { paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.xl }]}>
      <View style={styles.icon}>
        <Ionicons name="construct-outline" size={34} color={colors.royalSteel} />
      </View>
      <AppText variant="title" style={styles.center}>
        This screen didn’t load properly
      </AppText>
      <AppText variant="body" tone="muted" style={styles.center}>
        {gaveUp
          ? "Still not loading. Go home and try this screen later — your account, downloads and saved stories are safe."
          : "Retry refreshes public reads on this screen without restarting the app. You stay signed in and keep your saved work, or you can head home."}
      </AppText>
      {notice ? <AppText variant="body" tone="muted" style={styles.center}>{notice}</AppText> : null}
      <View style={styles.buttons}>
        {gaveUp ? null : <Button label="Retry" icon="refresh" loading={busy} onPress={() => void onRetry()} />}
        <Button
          label="Go home"
          variant="secondary"
          icon="home-outline"
          onPress={() => {
            try {
              router.replace("/(tabs)/home");
            } catch {
              void retry();
            }
          }}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.md, paddingHorizontal: spacing.xl, backgroundColor: colors.cloud },
  icon: { width: 68, height: 68, borderRadius: 34, alignItems: "center", justifyContent: "center", backgroundColor: colors.mist },
  center: { textAlign: "center" },
  buttons: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm },
});
