import { Pressable, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "./text";

/** Filter / segmented chip. `role="tab"` is used when chips switch views. */
export function Chip({
  label,
  selected,
  onPress,
  icon,
  role = "button",
}: {
  label: string;
  selected?: boolean;
  onPress: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  role?: "button" | "tab";
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={role}
      accessibilityState={{ selected: Boolean(selected) }}
      hitSlop={4}
      style={({ pressed }) => [styles.chip, selected && styles.selected, pressed && styles.pressed]}
    >
      {icon ? <Ionicons name={icon} size={14} color={selected ? colors.white : colors.royalSteel} /> : null}
      <AppText variant="small" style={[styles.label, selected && styles.labelSelected]} numberOfLines={1}>
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    minHeight: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  selected: { backgroundColor: colors.navy, borderColor: colors.navy },
  pressed: { opacity: 0.85 },
  label: { color: colors.inkSoft, fontWeight: "700" },
  labelSelected: { color: colors.white },
});
