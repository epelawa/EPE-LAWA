import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, touch } from "../../theme";

/** Round icon-only button with an accessible name and optional dot indicator. */
export function IconButton({
  icon,
  label,
  onPress,
  tone = "light",
  dot,
  size = 22,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  tone?: "light" | "dark" | "glass" | "scrim";
  dot?: boolean;
  size?: number;
}) {
  const bg = tone === "dark" ? colors.navy : tone === "glass" ? "rgba(255,255,255,0.14)" : tone === "scrim" ? "rgba(10,16,35,0.5)" : colors.white;
  const fg = tone === "light" ? colors.navy : colors.white;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={({ pressed }) => [styles.button, { backgroundColor: bg }, tone === "light" && styles.bordered, pressed && styles.pressed]}
    >
      <Ionicons name={icon} size={size} color={fg} />
      {dot ? <View style={styles.dot} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { width: touch.min, height: touch.min, borderRadius: touch.min / 2, alignItems: "center", justifyContent: "center" },
  bordered: { borderWidth: 1, borderColor: colors.hairline },
  pressed: { opacity: 0.8 },
  dot: { position: "absolute", top: 10, right: 11, width: 8, height: 8, borderRadius: 4, backgroundColor: colors.live, borderWidth: 1.5, borderColor: colors.white },
});
