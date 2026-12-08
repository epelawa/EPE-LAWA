/**
 * Persistent mini-player — keeps the current radio stream in reach on every
 * screen. Hidden until the listener presses Play; stays hidden after they
 * close it until the next Play. Docks above the floating tab bar on tab
 * screens, and at the bottom edge elsewhere. Tapping it opens the Radio tab.
 */
import { useEffect, useRef } from "react";
import { Animated, Easing, Pressable, StyleSheet, View } from "react-native";
import { router, useSegments } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { AppText } from "./text";
import { GlassFill, useGlassBlur } from "./glass";
import { haptic } from "../../lib/haptics";
import { useNavLayout } from "../../features/navigation/nav-layout";
import { TAB_BAR_HEIGHT } from "./tab-bar";
import { colors, radius, shadow, spacing, zIndex } from "../../theme";
import { currentStation, isActive, statusMessage, useRadioStore } from "../../features/radio/store";
import { stationLabel } from "../../features/radio/stations";

function Equalizer({ active }: { active: boolean }) {
  const bars = useRef([0, 1, 2].map(() => new Animated.Value(0.4))).current;
  useEffect(() => {
    if (!active) {
      bars.forEach((bar) => bar.setValue(0.4));
      return;
    }
    const loops = bars.map((bar, index) =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(bar, { toValue: 1, duration: 320 + index * 90, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          Animated.timing(bar, { toValue: 0.3, duration: 300 + index * 70, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        ]),
      ),
    );
    loops.forEach((loop) => loop.start());
    return () => loops.forEach((loop) => loop.stop());
  }, [active, bars]);
  return (
    <View style={styles.eq}>
      {bars.map((bar, index) => (
        <Animated.View key={index} style={[styles.eqBar, { transform: [{ scaleY: bar }] }]} />
      ))}
    </View>
  );
}

export function MiniPlayer() {
  const snapshot = useRadioStore();
  const insets = useSafeAreaInsets();
  const segments = useSegments() as string[];
  const navMode = useNavLayout().mode;
  const glass = useGlassBlur();
  const visible = snapshot.started && !snapshot.miniHidden;
  const onTabs = segments[0] === "(tabs)";
  const onRadio = onTabs && segments[1] === "radio";
  if (!visible || onRadio) return null;

  const station = currentStation(snapshot);
  const active = isActive(snapshot.status);
  const bottom = onTabs && navMode === "bar" ? Math.max(insets.bottom, spacing.sm) + TAB_BAR_HEIGHT + spacing.sm : insets.bottom + spacing.sm;

  return (
    <View pointerEvents="box-none" style={[styles.bar, { bottom }]} accessibilityLiveRegion="polite">
      <Pressable style={[styles.inner, glass && styles.innerGlass]} onPress={() => router.navigate("/(tabs)/radio")} accessibilityRole="button" accessibilityLabel={`Open radio. ${statusMessage(snapshot)}`}>
        <GlassFill />
        <View style={styles.art}>
          <Equalizer active={snapshot.status === "playing"} />
        </View>
        <View style={styles.info}>
          <AppText variant="subtitle" tone="inverse" numberOfLines={1}>
            {stationLabel(station)}
          </AppText>
          <AppText variant="caption" tone="inverseMuted" numberOfLines={1}>
            {statusMessage(snapshot)}
          </AppText>
        </View>
        {snapshot.sleepAt ? <Ionicons name="moon" size={14} color={colors.iceBlue} accessibilityLabel="Sleep timer on" /> : null}
        <Pressable
          onPress={() => {
            haptic.tap();
            if (active) snapshot.pause();
            else void snapshot.play();
          }}
          accessibilityRole="button"
          accessibilityLabel={active ? "Pause radio" : "Play radio"}
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        >
          <Ionicons name={active ? "pause" : "play"} size={18} color={colors.heading} style={active ? undefined : styles.playIcon} />
        </Pressable>
        <Pressable
          onPress={() => {
            haptic.tap();
            // Closing the player stops the stream too (hideMiniPlayer → stop), instantly.
            snapshot.hideMiniPlayer();
          }}
          accessibilityRole="button"
          accessibilityLabel="Stop radio and close the player"
          hitSlop={8}
          style={({ pressed }) => [styles.close, pressed && styles.pressed]}
        >
          <Ionicons name="close" size={18} color={colors.silver} />
        </Pressable>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  // Frosted: the blur shows through a lighter tint (text stays white on dark).
  innerGlass: { backgroundColor: "rgba(23,38,74,0.62)" },
  bar: { position: "absolute", left: spacing.md, right: spacing.md, zIndex: zIndex.miniPlayer },
  inner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.navy,
    borderRadius: radius.lg,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.18)",
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    ...shadow.raised,
  },
  art: { width: 40, height: 40, borderRadius: radius.md, backgroundColor: colors.accentFill, alignItems: "center", justifyContent: "center" },
  eq: { flexDirection: "row", alignItems: "center", gap: 3, height: 18 },
  eqBar: { width: 3, height: 18, borderRadius: 2, backgroundColor: colors.surface },
  info: { flex: 1, minWidth: 0 },
  button: { width: 38, height: 38, borderRadius: radius.pill, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },
  close: { width: 30, height: 30, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.8 },
  playIcon: { marginLeft: 2 },
});
