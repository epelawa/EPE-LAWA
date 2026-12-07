import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, touch } from "../../theme";
import { CountBadge } from "./count-badge";

/** Round icon-only button with an accessible name and optional dot indicator. */
export function IconButton({
  icon,
  label,
  onPress,
  tone = "light",
  dot,
  badge = 0,
  size = 22,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  /** "bare": no circle behind the icon (white icon on a dark header). */
  tone?: "light" | "dark" | "glass" | "scrim" | "bare";
  dot?: boolean;
  /** Unread count (1–9, then 9+); takes the place of the dot. */
  badge?: number;
  size?: number;
}) {
  const bg = tone === "dark" ? colors.navy : tone === "glass" ? "rgba(255,255,255,0.14)" : tone === "scrim" ? "rgba(10,16,35,0.5)" : tone === "bare" ? "transparent" : colors.white;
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
      {badge > 0 ? <CountBadge count={badge} style={styles.badge} /> : dot ? <View style={[styles.dot, tone === "bare" && styles.dotBare]} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { width: touch.min, height: touch.min, borderRadius: touch.min / 2, alignItems: "center", justifyContent: "center" },
  bordered: { borderWidth: 1, borderColor: colors.hairline },
  pressed: { opacity: 0.8 },
  badge: { position: "absolute", top: 4, right: 2 },
  dot: { position: "absolute", top: 10, right: 11, width: 8, height: 8, borderRadius: 4, backgroundColor: colors.live, borderWidth: 1.5, borderColor: colors.white },
  // No circle behind the bell: the ring would read as a white blob on the navy header.
  dotBare: { borderColor: colors.navy },
});
