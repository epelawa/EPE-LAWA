import { ActivityIndicator, Pressable, StyleSheet, View, useWindowDimensions, type StyleProp, type ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing, touch } from "../../theme";
import { AppText } from "./text";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "inverse";

type Props = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  variant?: Variant;
  size?: "sm" | "md";
  icon?: keyof typeof Ionicons.glyphMap;
  fullWidth?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
};

const palette: Record<Variant, { bg: string; fg: string; border: string }> = {
  primary: { bg: colors.navy, fg: colors.white, border: colors.navy },
  secondary: { bg: colors.surface, fg: colors.heading, border: colors.hairline },
  ghost: { bg: "transparent", fg: colors.royalSteel, border: "transparent" },
  danger: { bg: colors.dangerFill, fg: colors.white, border: colors.dangerFill },
  inverse: { bg: colors.white, fg: colors.navy, border: colors.white },
};

/** Phones narrower than this get tighter side padding so two buttons side by side keep whole labels. */
export const NARROW_PHONE = 380;

/** Brand button: 44 dp minimum target, optional icon, honest loading state. */
export function Button({ label, onPress, disabled, loading, variant = "primary", size = "md", icon, fullWidth, accessibilityLabel, style }: Props) {
  const tone = palette[variant];
  const inactive = Boolean(disabled || loading);
  const narrow = useWindowDimensions().width < NARROW_PHONE;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: inactive, busy: Boolean(loading) }}
      onPress={onPress}
      disabled={inactive}
      hitSlop={size === "sm" ? 6 : 0}
      style={({ pressed }) => [
        styles.base,
        size === "sm" ? styles.sm : styles.md,
        narrow && size !== "sm" && styles.mdNarrow,
        { backgroundColor: tone.bg, borderColor: tone.border },
        fullWidth && styles.full,
        inactive && styles.disabled,
        pressed && !inactive && styles.pressed,
        style,
      ]}
    >
      <View style={styles.row}>
        {loading ? (
          <ActivityIndicator size="small" color={tone.fg} />
        ) : icon ? (
          <Ionicons name={icon} size={size === "sm" ? 16 : 18} color={tone.fg} />
        ) : null}
        <AppText variant={size === "sm" ? "small" : "subtitle"} style={[styles.label, { color: tone.fg }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
          {label}
        </AppText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md,
    borderWidth: 1,
  },
  md: { minHeight: touch.min + 4, paddingHorizontal: spacing.xl, paddingVertical: spacing.sm },
  sm: { minHeight: 36, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  mdNarrow: { paddingHorizontal: spacing.md },
  full: { alignSelf: "stretch" },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, maxWidth: "100%" },
  label: { fontWeight: "700", flexShrink: 1 },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.86, transform: [{ scale: 0.985 }] },
});
