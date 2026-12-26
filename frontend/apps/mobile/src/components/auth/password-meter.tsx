import { StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../ui/text";
import { passwordChecks, passwordStrength } from "../../features/auth/account";

const BAR_COLORS = [colors.hairline, colors.danger, colors.warning, colors.cobalt, colors.success];

/** Live strength bar plus the four website rules, ticked as they are met. */
export function PasswordMeter({ password }: { password: string }) {
  const { score, label } = passwordStrength(password);
  return (
    <View style={styles.wrap} accessibilityLabel={password ? `Password strength: ${label}` : undefined}>
      <View style={styles.bars}>
        {[1, 2, 3, 4].map((i) => (
          <View key={i} style={[styles.bar, { backgroundColor: i <= score ? BAR_COLORS[score] : colors.hairline }]} />
        ))}
      </View>
      <View style={styles.rules}>
        {passwordChecks(password).map((check) => (
          <View key={check.label} style={styles.rule}>
            <Ionicons name={check.ok ? "checkmark-circle" : "ellipse-outline"} size={14} color={check.ok ? colors.success : colors.silver} />
            <AppText variant="caption" style={check.ok ? styles.ok : undefined}>
              {check.label}
            </AppText>
          </View>
        ))}
        {label ? (
          <AppText variant="caption" style={[styles.label, { color: BAR_COLORS[score] }]}>
            {label}
          </AppText>
        ) : null}
      </View>
      <AppText variant="caption" tone="muted">Strength hints are not a breach check. On submit, the breach-list service receives only a short hash prefix, not your password.</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  bars: { flexDirection: "row", gap: 4 },
  bar: { flex: 1, height: 4, borderRadius: radius.pill },
  rules: { flexDirection: "row", flexWrap: "wrap", columnGap: spacing.md, rowGap: 4, alignItems: "center" },
  rule: { flexDirection: "row", alignItems: "center", gap: 4 },
  ok: { color: colors.success },
  label: { marginLeft: "auto", fontWeight: "700" },
});
