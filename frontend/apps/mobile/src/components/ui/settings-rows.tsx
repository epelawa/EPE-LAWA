/** The rows and groups of Settings (Me) and its sub-pages: one look everywhere. */
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { AppText } from "./text";
import { colors, radius, spacing } from "../../theme";
import { haptic } from "../../lib/haptics";

export type IconName = keyof typeof Ionicons.glyphMap;

export function Row({ icon, label, note, onPress, right, tone = "default" }: { icon: IconName; label: string; note?: string; onPress?: () => void; right?: ReactNode; tone?: "default" | "danger" }) {
  const danger = tone === "danger";
  return (
    <Pressable
      onPress={
        onPress
          ? () => {
              haptic.select();
              onPress();
            }
          : undefined
      }
      disabled={!onPress}
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={note ? `${label}. ${note}` : label}
      style={({ pressed }) => [styles.row, pressed && onPress && styles.pressed]}
    >
      <View style={[styles.rowIcon, danger && styles.rowIconDanger]}>
        <Ionicons name={icon} size={18} color={danger ? colors.danger : colors.royalSteel} />
      </View>
      <View style={styles.flex}>
        <AppText variant="body" tone={danger ? "danger" : undefined}>
          {label}
        </AppText>
        {note ? <AppText variant="caption">{note}</AppText> : null}
      </View>
      {right ?? (onPress ? <Ionicons name="chevron-forward" size={18} color={colors.silver} /> : null)}
    </Pressable>
  );
}

export function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <AppText variant="label" tone="accent" style={styles.groupLabel}>
        {label}
      </AppText>
      <View style={styles.group}>{children}</View>
    </>
  );
}


export const toggleColors = { trackColor: { true: colors.cobalt, false: colors.hairline }, thumbColor: colors.white } as const;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.85 },
  groupLabel: { paddingHorizontal: spacing.lg, marginTop: spacing.xl, marginBottom: spacing.sm },
  group: { marginHorizontal: spacing.lg, backgroundColor: colors.surface, borderRadius: radius.lg, overflow: "hidden", borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.md, paddingVertical: spacing.md, minHeight: 56, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
  rowIcon: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.mist, alignItems: "center", justifyContent: "center" },
  rowIconDanger: { backgroundColor: colors.dangerSoft },
});
