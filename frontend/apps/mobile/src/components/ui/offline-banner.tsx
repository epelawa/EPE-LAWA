import { StyleSheet, View } from "react-native";
import { colors, spacing, zIndex } from "../../theme";
import { useOffline } from "../../hooks/use-offline";
import { AppText } from "./text";

/** Slim sand banner when the device is offline; sits above the tab bar. */
export function OfflineBanner() {
  const offline = useOffline();
  if (!offline) return null;
  return (
    <View style={styles.banner} accessibilityLiveRegion="polite" accessibilityRole="alert">
      <AppText variant="caption" style={styles.label}>You are offline. Showing what was already loaded.</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: colors.sand,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
    zIndex: zIndex.banner,
  },
  label: { color: colors.charcoal },
});
