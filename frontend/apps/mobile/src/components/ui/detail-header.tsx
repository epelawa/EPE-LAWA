import type { ReactNode } from "react";
import { Animated, Dimensions, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, spacing } from "../../theme";
import { AppText } from "./text";
import { IconButton } from "./icon-button";

/**
 * Every page header except Home sits about 1.5% of the screen height lower than
 * the status bar, for breathing room. Measured once from the long side of the
 * screen, so it stays the same when the phone rotates.
 */
export const HEADER_NUDGE = Math.round(Math.max(Dimensions.get("screen").height, Dimensions.get("screen").width) * 0.015);
/** Height of the bar below the status bar, including the nudge (pages pad their content by this). */
export const DETAIL_BAR_HEIGHT = 56 + HEADER_NUDGE;

/** Back to the previous screen, or Home when the screen was opened from a link. */
export function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace("/(tabs)/home");
}

/**
 * Header for detail screens. Over a hero it starts transparent with glass
 * buttons and turns into a solid bar with the title as the page scrolls
 * (`scrollY`). Without `scrollY` it is a solid bar from the start.
 */
export function DetailHeader({ title, scrollY, fadeAt = 180, right, back = true }: { title?: string; scrollY?: Animated.Value; fadeAt?: number; right?: ReactNode; back?: boolean }) {
  const insets = useSafeAreaInsets();
  const solid = scrollY ? scrollY.interpolate({ inputRange: [fadeAt - 60, fadeAt], outputRange: [0, 1], extrapolate: "clamp" }) : 1;
  return (
    <View style={[styles.wrap, { paddingTop: insets.top, height: insets.top + DETAIL_BAR_HEIGHT }]} pointerEvents="box-none">
      <Animated.View style={[StyleSheet.absoluteFill, styles.solid, { opacity: solid }]} />
      <View style={[styles.row, { paddingTop: HEADER_NUDGE }]} pointerEvents="box-none">
        {back ? <IconButton icon="arrow-back" label="Back" tone={scrollY ? "scrim" : "light"} onPress={goBack} /> : <View style={{ width: spacing.sm }} />}
        <Animated.View style={[styles.title, { opacity: solid }]}>
          {title ? (
            <AppText variant="subtitle" numberOfLines={1}>
              {title}
            </AppText>
          ) : null}
        </Animated.View>
        <View style={styles.right}>{right}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", top: 0, left: 0, right: 0, zIndex: 20 },
  solid: { backgroundColor: colors.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
  row: { flex: 1, flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.md },
  title: { flex: 1 },
  right: { flexDirection: "row", gap: spacing.sm },
});
