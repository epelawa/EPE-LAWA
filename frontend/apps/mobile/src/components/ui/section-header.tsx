import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, spacing } from "../../theme";
import { AppText } from "./text";

/** Section title with an optional "See all" action. */
export function SectionHeader({
  title,
  overline,
  actionLabel = "See all",
  onAction,
}: {
  title: string;
  overline?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.row}>
      <View style={styles.copy}>
        {overline ? (
          <AppText variant="overline" tone="accent">
            {overline}
          </AppText>
        ) : null}
        <AppText variant="headline" accessibilityRole="header">
          {title}
        </AppText>
      </View>
      {onAction ? (
        <Pressable onPress={onAction} accessibilityRole="button" accessibilityLabel={`${actionLabel}: ${title}`} hitSlop={10} style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
          <AppText variant="small" tone="accent" style={styles.actionLabel}>
            {actionLabel}
          </AppText>
          <Ionicons name="chevron-forward" size={14} color={colors.royalSteel} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: spacing.md, marginBottom: spacing.md },
  copy: { flex: 1, gap: 2 },
  action: { flexDirection: "row", alignItems: "center", gap: 2, minHeight: 32 },
  actionLabel: { fontWeight: "700" },
  pressed: { opacity: 0.6 },
});
