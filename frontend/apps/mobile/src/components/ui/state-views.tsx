import { StyleSheet, View } from "react-native";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "./text";

export function SkeletonRow({ height = 96 }: { height?: number }) {
  return <View style={[styles.skeleton, { height }]} />;
}

export function EmptyState({ title, note }: { title: string; note?: string }) {
  return (
    <View style={styles.wrap}>
      <AppText variant="title" style={styles.title}>{title}</AppText>
      {note ? <AppText variant="caption" style={styles.note}>{note}</AppText> : null}
    </View>
  );
}

export function ErrorState({ title = "Something went wrong", note, onRetry }: { title?: string; note?: string; onRetry?: () => void }) {
  return (
    <View style={styles.wrap}>
      <AppText variant="title" style={[styles.title, { color: colors.danger }]}>{title}</AppText>
      {note ? <AppText variant="caption" style={styles.note}>{note}</AppText> : null}
      {onRetry ? (
        <AppText variant="body" onPress={onRetry} style={styles.retry}>Try again</AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  skeleton: {
    backgroundColor: colors.sand,
    borderRadius: radius.card,
    marginBottom: spacing.md,
    opacity: 0.6,
  },
  wrap: {
    alignItems: "center",
    paddingVertical: spacing.xxl,
    gap: spacing.sm,
  },
  title: { textAlign: "center" },
  note: { textAlign: "center", paddingHorizontal: spacing.xl },
  retry: { color: colors.forest, textDecorationLine: "underline", padding: spacing.sm },
});
