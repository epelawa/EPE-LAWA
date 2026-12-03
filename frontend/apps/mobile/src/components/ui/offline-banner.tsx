import { StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, spacing, zIndex } from "../../theme";
import { useOffline } from "../../hooks/use-offline";
import { AppText } from "./text";

/** Slim banner while the device is offline; cached screens stay readable underneath. */
export function OfflineBanner() {
  const offline = useOffline();
  const insets = useSafeAreaInsets();
  if (!offline) return null;
  return (
    <View style={[styles.banner, { paddingTop: insets.top + spacing.xs }]} accessibilityLiveRegion="polite" accessibilityRole="alert">
      <Ionicons name="cloud-offline-outline" size={14} color={colors.white} />
      <AppText variant="caption" tone="inverse" style={styles.label}>
        You're offline — showing what was already loaded.
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    backgroundColor: colors.inkSoft,
    paddingBottom: spacing.xs,
    zIndex: zIndex.banner,
  },
  label: { fontWeight: "700" },
});
