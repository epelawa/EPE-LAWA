import { Platform, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "../src/components/ui/text";
import { CURRENT_RELEASE } from "../src/features/library/whats-new";
import { LEGACY_NOTES } from "../src/features/library/release-notes";
import { ManagedContentScreen } from "../src/features/managed-content/screen";
import { colors, spacing } from "../src/theme";

function ReleaseHistory() {
  const history = [
    ...(CURRENT_RELEASE ? [{ id: CURRENT_RELEASE.id, title: `Version ${CURRENT_RELEASE.version}`, date: CURRENT_RELEASE.date, items: CURRENT_RELEASE.items }] : []),
    { id: "legacy", title: "Earlier updates", date: null, items: LEGACY_NOTES },
  ];
  return (
    <View style={styles.history}>
      <AppText variant="title" accessibilityRole="header">Release history</AppText>
      {history.map((release) => (
        <View key={release.id} style={styles.release}>
          <AppText variant="subtitle">{release.title}</AppText>
          <AppText variant="caption" tone="muted">{release.date ?? "Original release date not recorded"}</AppText>
          {release.items.filter((item) => !item.android || Platform.OS === "android").map((item) => (
            <View key={item.title} style={styles.item}>
              <AppText variant="subtitle">{item.title}</AppText>
              <AppText variant="body">{item.note}</AppText>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

export default function ReleaseHistoryScreen() {
  return <ManagedContentScreen kind="update" title="What’s New" description="Published product updates and community news from EPE LAWA." footer={<ReleaseHistory />} />;
}

const styles = StyleSheet.create({
  history: { gap: spacing.md, marginTop: spacing.lg, paddingTop: spacing.lg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  release: { gap: spacing.sm },
  item: { gap: 4 },
});

export { RouteErrorBoundary as ErrorBoundary } from "../src/components/ui/route-error";
