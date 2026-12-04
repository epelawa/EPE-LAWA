/**
 * Per-screen error boundary (Expo Router picks up `export { RouteErrorBoundary
 * as ErrorBoundary }` from a route file). A crash inside one screen shows a
 * calm "try again / go home" card in that screen only — tabs, the radio
 * mini-player and the rest of the app keep working.
 */
import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { router, type ErrorBoundaryProps } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, spacing } from "../../theme";
import { AppText } from "./text";
import { Button } from "./button";
import { reportError } from "../../lib/crash-guard";

export function RouteErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const insets = useSafeAreaInsets();
  useEffect(() => reportError(error, "route"), [error]);
  return (
    <View style={[styles.wrap, { paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.xl }]}>
      <View style={styles.icon}>
        <Ionicons name="construct-outline" size={34} color={colors.royalSteel} />
      </View>
      <AppText variant="title" style={styles.center}>
        This screen didn’t load properly
      </AppText>
      <AppText variant="body" tone="muted" style={styles.center}>
        The rest of EPE LAWA is fine. Try again, or head back home.
      </AppText>
      <View style={styles.buttons}>
        <Button label="Try again" icon="refresh" onPress={() => void retry()} />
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
