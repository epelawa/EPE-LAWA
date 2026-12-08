import type { ReactNode } from "react";
import { Animated, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, spacing } from "../../theme";
import { AppText } from "./text";
import { IconButton } from "./icon-button";

export const DETAIL_BAR_HEIGHT = 56;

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
      <View style={styles.row} pointerEvents="box-none">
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
