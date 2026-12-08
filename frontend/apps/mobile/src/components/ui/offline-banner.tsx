import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSegments } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing, zIndex } from "../../theme";
import { useConnection } from "../../lib/connection";
import { useNavLayout } from "../../features/navigation/nav-layout";
import { useRadioStore } from "../../features/radio/store";
import { ENTER_EASING, ENTER_MS, ENTER_SLIDE, EXIT_MS, prefersReducedMotion } from "../../lib/motion";
import { TAB_BAR_HEIGHT } from "./tab-bar";
import { AppText } from "./text";

/** How long "Back online" stays before the capsule fades away. */
const BACK_ONLINE_MS = 1_600;
/** The radio mini-player's height (40 px art + padding), so the capsule sits above it. */
const MINI_PLAYER_HEIGHT = 56;

type Shown = "offline" | "connecting" | "back";

/**
 * A small capsule near the bottom of the screen, like iOS: "No connection" while
 * offline, "Connecting…" with a spinner on the way back, then "Back online" for a
 * moment. It never covers the header or the page, ignores a weak signal's
 * flicker (useConnection), and stays out of open chats, whose header says it.
 */
export function OfflineBanner() {
  const status = useConnection();
  const insets = useSafeAreaInsets();
  const segments = useSegments() as string[];
  const navMode = useNavLayout().mode;
  const radio = useRadioStore();
  const [shown, setShown] = useState<Shown | null>(status === "online" ? null : status);
  const progress = useRef(new Animated.Value(status === "online" ? 0 : 1)).current;
  const wasDown = useRef(status !== "online");

  useEffect(() => {
    if (status !== "online") {
      wasDown.current = true;
      setShown(status);
      return undefined;
    }
    if (!wasDown.current) return undefined;
    wasDown.current = false;
    setShown("back");
    const timer = setTimeout(() => setShown(null), BACK_ONLINE_MS);
    return () => clearTimeout(timer);
  }, [status]);

  const visible = shown !== null;
  const [mounted, setMounted] = useState(visible);
  useEffect(() => {
    if (visible) setMounted(true);
    const reduce = prefersReducedMotion();
    Animated.timing(progress, { toValue: visible ? 1 : 0, duration: reduce ? 0 : visible ? ENTER_MS : EXIT_MS, easing: ENTER_EASING, useNativeDriver: true }).start(({ finished }) => {
      if (finished && !visible) setMounted(false);
    });
  }, [visible, progress]);

  // An open chat shows "Waiting for network…" / "Connecting…" in its header instead.
  const inChat = segments[0] === "chats";
  if (!mounted || inChat) return null;

  const onTabs = segments[0] === "(tabs)";
  const miniPlayer = radio.started && !radio.miniHidden && !(onTabs && segments[1] === "radio");
  const bottom = (onTabs && navMode === "bar" ? Math.max(insets.bottom, spacing.sm) + TAB_BAR_HEIGHT + spacing.sm : insets.bottom + spacing.md)
    + (miniPlayer ? MINI_PLAYER_HEIGHT + spacing.sm : 0);
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [ENTER_SLIDE, 0] });
  const scale = progress.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] });
  const label = shown === "offline" ? "No connection" : shown === "connecting" ? "Connecting…" : "Back online";

  return (
    <View pointerEvents="none" style={[styles.wrap, { bottom }]}>
      <Animated.View
        style={[styles.capsule, { opacity: progress, transform: [{ translateY }, { scale }] }]}
        accessibilityLiveRegion="polite"
        accessibilityRole="alert"
        accessibilityLabel={shown === "offline" ? "No connection. Showing what was already loaded." : label}
      >
        {shown === "connecting" ? (
          <ActivityIndicator size="small" color={colors.white} style={styles.spinner} />
        ) : (
          <Ionicons name={shown === "back" ? "checkmark-circle" : "cloud-offline"} size={15} color={shown === "back" ? "#7EE2A8" : colors.white} />
        )}
        <AppText variant="caption" fixedSize style={styles.label}>{label}</AppText>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 0, right: 0, alignItems: "center", zIndex: zIndex.banner },
  capsule: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    minHeight: 34,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: "rgba(10, 16, 35, 0.9)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.14)",
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  spinner: { transform: [{ scale: 0.75 }], width: 15, height: 15 },
  label: { color: colors.white, fontWeight: "600", letterSpacing: 0.1 },
});
