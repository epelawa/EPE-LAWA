import { StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "./text";

type Tone = "neutral" | "info" | "success" | "warning" | "danger" | "live" | "inverse";

const tones: Record<Tone, { bg: string; fg: string }> = {
  neutral: { bg: colors.mist, fg: colors.inkSoft },
  info: { bg: colors.mist, fg: colors.royalSteel },
  success: { bg: colors.successSoft, fg: colors.success },
  warning: { bg: colors.warningSoft, fg: colors.warning },
  danger: { bg: colors.dangerSoft, fg: colors.danger },
  live: { bg: colors.live, fg: colors.white },
  inverse: { bg: "rgba(255,255,255,0.16)", fg: colors.white },
};

export function Badge({ label, tone = "neutral", icon }: { label: string; tone?: Tone; icon?: keyof typeof Ionicons.glyphMap }) {
  const palette = tones[tone];
  return (
    <View style={[styles.badge, { backgroundColor: palette.bg }]}>
      {icon ? <Ionicons name={icon} size={11} color={palette.fg} /> : null}
      <AppText variant="overline" style={{ color: palette.fg }} numberOfLines={1}>
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    alignSelf: "flex-start",
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
});
