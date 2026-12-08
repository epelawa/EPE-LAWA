import { useEffect, useRef } from "react";
import { Animated, Pressable, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { colors, gradients, shadow, spacing } from "../../theme";
import { haptic } from "../../lib/haptics";
import { AppText } from "./text";
import { ENTER_EASING, ENTER_MS } from "../../lib/motion";

/** Floating action button (bottom-right), springs in on mount. Optional label makes it an extended FAB. */
export function Fab({ icon = "add", label, accessibilityLabel, onPress, bottom }: { icon?: keyof typeof Ionicons.glyphMap; label?: string; accessibilityLabel: string; onPress: () => void; bottom: number }) {
  const scale = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(scale, { toValue: 1, duration: ENTER_MS, easing: ENTER_EASING, useNativeDriver: true }).start();
  }, [scale]);
  return (
    <Animated.View style={[styles.wrap, { bottom, transform: [{ scale }] }]} pointerEvents="box-none">
      <Pressable
        onPress={() => {
          haptic.select();
          onPress();
        }}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        hitSlop={8}
        style={({ pressed }) => [pressed && styles.pressed]}
      >
        <LinearGradient colors={[...gradients.heroSoft]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.button, label ? styles.extended : null]}>
          <Ionicons name={icon} size={26} color={colors.white} />
          {label ? (
            <AppText variant="subtitle" tone="inverse">
              {label}
            </AppText>
          ) : null}
        </LinearGradient>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", right: spacing.lg, zIndex: 30 },
  button: { minWidth: 58, height: 58, borderRadius: 29, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: spacing.sm, ...shadow.raised },
  extended: { paddingHorizontal: spacing.lg },
  pressed: { opacity: 0.9, transform: [{ scale: 0.96 }] },
});
