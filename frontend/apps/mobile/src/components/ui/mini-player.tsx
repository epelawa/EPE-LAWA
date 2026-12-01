/**
 * Persistent mini-player bar — keeps the current radio stream visible across
 * every tab, exactly like the website's mini-player. Hidden until the listener
 * presses Play, and stays hidden if they close it until the next Play.
 */

import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { AppText } from "./text";
import { colors, spacing, radius, zIndex } from "../../theme";
import { currentStation, isActive, statusMessage, useRadioStore } from "../../features/radio/store";
import { stationLabel } from "../../features/radio/stations";

export function MiniPlayer() {
  const snapshot = useRadioStore();
  const insets = useSafeAreaInsets();
  const visible = snapshot.started && !snapshot.miniHidden;
  if (!visible) return null;

  const station = currentStation(snapshot);
  const active = isActive(snapshot.status);

  return (
    <View
      pointerEvents="box-none"
      style={[styles.bar, { bottom: insets.bottom + spacing.sm }]}
      accessibilityLiveRegion="polite"
    >
      <View style={styles.inner}>
        <View style={styles.info}>
          <AppText variant="title" numberOfLines={1} style={styles.station}>
            {stationLabel(station)}
          </AppText>
          <AppText variant="caption" numberOfLines={1}>
            {statusMessage(snapshot)}
          </AppText>
        </View>
        <Pressable
          onPress={() => (active ? snapshot.pause() : void snapshot.play())}
          accessibilityRole="button"
          accessibilityLabel={active ? "Pause radio" : "Play radio"}
          style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
        >
          <Ionicons name={active ? "pause" : "play"} size={18} color={colors.ivory} style={active ? undefined : styles.playIcon} />
        </Pressable>
        <Pressable
          onPress={snapshot.hideMiniPlayer}
          accessibilityRole="button"
          accessibilityLabel="Hide mini-player"
          hitSlop={8}
          style={({ pressed }) => [styles.close, pressed && styles.buttonPressed]}
        >
          <Ionicons name="close" size={18} color={colors.charcoalMuted} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: "absolute",
    left: spacing.lg,
    right: spacing.lg,
    zIndex: zIndex.miniPlayer,
  },
  inner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.white,
    borderColor: colors.hairline,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.card,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    shadowColor: colors.charcoal,
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  info: { flex: 1, minWidth: 0 },
  station: { color: colors.forest },
  button: {
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    backgroundColor: colors.forest,
    alignItems: "center",
    justifyContent: "center",
  },
  close: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
  buttonPressed: { opacity: 0.8 },
  playIcon: { marginLeft: 1 },
});
