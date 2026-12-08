import { useEffect, useRef, useState } from "react";
import { Animated, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, spacing, zIndex } from "../../theme";
import { useOffline } from "../../hooks/use-offline";
import { ENTER_EASING, ENTER_MS, ENTER_SLIDE, EXIT_MS, prefersReducedMotion } from "../../lib/motion";
import { AppText } from "./text";

/**
 * Slim banner while the device is offline; cached screens stay readable underneath.
 * Fades and slides in (and back out when the connection returns), never pops.
 */
export function OfflineBanner() {
  const offline = useOffline();
  const insets = useSafeAreaInsets();
  const [mounted, setMounted] = useState(offline);
  const progress = useRef(new Animated.Value(offline ? 1 : 0)).current;

  useEffect(() => {
    if (offline) setMounted(true);
    const reduce = prefersReducedMotion();
    Animated.timing(progress, { toValue: offline ? 1 : 0, duration: reduce ? 0 : offline ? ENTER_MS : EXIT_MS, easing: ENTER_EASING, useNativeDriver: true }).start(({ finished }) => {
      if (finished && !offline) setMounted(false);
    });
  }, [offline, progress]);

  if (!mounted) return null;
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [-ENTER_SLIDE, 0] });
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.banner, { paddingTop: insets.top + spacing.xs, opacity: progress, transform: [{ translateY }] }]}
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
    >
      <Ionicons name="cloud-offline-outline" size={14} color={colors.white} />
      <AppText variant="caption" tone="inverse" style={styles.label}>
        You're offline — showing what was already loaded.
      </AppText>
    </Animated.View>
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
    backgroundColor: colors.navy,
    paddingBottom: spacing.xs,
    zIndex: zIndex.banner,
  },
  label: { fontWeight: "700" },
});
