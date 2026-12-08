import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { colors } from "../../theme";
import { AppText } from "./text";

/** "1"–"9", then "9+". Zero or less shows nothing. */
export function badgeLabel(count: number): string | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  return count > 9 ? "9+" : String(Math.floor(count));
}

/** Small red unread badge (notification bell, Me, Admin). */
export function CountBadge({ count, border = colors.surface, style }: { count: number; border?: string; style?: StyleProp<ViewStyle> }) {
  const label = badgeLabel(count);
  if (!label) return null;
  return (
    <View style={[styles.badge, { borderColor: border }, label.length > 1 && styles.wide, style]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <AppText fixedSize variant="caption" maxFontSizeMultiplier={1} style={styles.text}>{label}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: "center", justifyContent: "center", backgroundColor: colors.live, borderWidth: 1.5 },
  wide: { minWidth: 24 },
  text: { color: colors.white, fontSize: 10, lineHeight: 12, fontWeight: "800" },
});
