/**
 * Me > Settings > Navigation: choose which sections sit in the bottom bar and
 * which go in More, within what fits on this screen. Home and Me are fixed.
 * Saved on this phone only; Reset goes back to the automatic layout.
 */
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ScrollView } from "../src/components/ui/scroll";
import { colors, radius, spacing } from "../src/theme";
import { AppText } from "../src/components/ui/text";
import { Button } from "../src/components/ui/button";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../src/components/ui/detail-header";
import { showToast } from "../src/components/ui/dialog";
import { haptic } from "../src/lib/haptics";
import { SECTION_LABELS, SECTION_ORDER, useNavLayout, useNavPrefs, type SectionKey } from "../src/features/navigation/nav-layout";

const ICONS: Record<SectionKey, keyof typeof Ionicons.glyphMap> = {
  home: "home-outline",
  news: "newspaper-outline",
  square: "chatbubbles-outline",
  itan: "book-outline",
  discover: "compass-outline",
  radio: "radio-outline",
};

export default function NavigationSettingsScreen() {
  const insets = useSafeAreaInsets();
  const layout = useNavLayout();
  const userMore = useNavPrefs((s) => s.userMore);
  const setUserMore = useNavPrefs((s) => s.setUserMore);
  const inBar = new Set(layout.pill);
  const barCount = layout.pill.length;

  const place = (key: SectionKey, where: "bar" | "more") => {
    if (key === "home") return;
    const current = new Set<SectionKey>(layout.more);
    if (where === "bar") {
      if (inBar.has(key)) return;
      if (barCount >= layout.fitLimit) {
        showToast(`Only ${layout.fitLimit} sections fit in the bar on this screen. Move one to More first.`, { icon: "information-circle" });
        return;
      }
      current.delete(key);
    } else {
      if (!inBar.has(key)) return;
      current.add(key);
    }
    haptic.select();
    setUserMore(SECTION_ORDER.filter((k) => current.has(k)));
  };

  return (
    <View style={styles.screen}>
      <DetailHeader title="Customize the bottom bar" />
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + DETAIL_BAR_HEIGHT + spacing.md, paddingHorizontal: spacing.lg, paddingBottom: insets.bottom + spacing.xxl, gap: spacing.md }}>
        <AppText variant="small" tone="muted">
          {layout.mode === "rail"
            ? "On this screen every section fits in the side rail. You can still move sections to More."
            : `This screen fits ${layout.fitLimit} section${layout.fitLimit === 1 ? "" : "s"} in the bar. The rest are one tap away in More. Scroll the bar to reveal labels; section swipes follow the order you see.`}
        </AppText>
        {SECTION_ORDER.map((key) => {
          const fixed = key === "home";
          const there = inBar.has(key);
          return (
            <View key={key} style={styles.row}>
              <View style={styles.icon}><Ionicons name={ICONS[key]} size={20} color={colors.royalSteel} /></View>
              <View style={styles.flex}>
                <AppText variant="body" style={styles.bold}>{SECTION_LABELS[key]}</AppText>
                <AppText variant="caption">{fixed ? "Always in the bar" : there ? "In the bar" : "In More"}</AppText>
              </View>
              {fixed ? (
                <Ionicons name="lock-closed-outline" size={18} color={colors.silver} accessibilityLabel="Fixed" />
              ) : (
                <View style={styles.segment} accessibilityRole="radiogroup" accessibilityLabel={`${SECTION_LABELS[key]} position`}>
                  <Choice label="Bar" selected={there} onPress={() => place(key, "bar")} disabled={!there && barCount >= layout.fitLimit} />
                  <Choice label="More" selected={!there} onPress={() => place(key, "more")} />
                </View>
              )}
            </View>
          );
        })}
        <View style={styles.row}>
          <View style={styles.icon}><Ionicons name="person-circle-outline" size={20} color={colors.royalSteel} /></View>
          <View style={styles.flex}>
            <AppText variant="body" style={styles.bold}>Me</AppText>
            <AppText variant="caption">Its own round button next to the bar</AppText>
          </View>
          <Ionicons name="lock-closed-outline" size={18} color={colors.silver} accessibilityLabel="Fixed" />
        </View>
        <Button
          label="Reset to automatic"
          variant="secondary"
          icon="refresh"
          disabled={userMore === null}
          onPress={() => { haptic.select(); setUserMore(null); showToast("The bar is back to automatic", { icon: "checkmark-circle" }); }}
        />
        <AppText variant="caption">Saved on this phone. On narrow screens or with large text, the sections that don’t fit move to More automatically (Radio first, then Discover).</AppText>
      </ScrollView>
    </View>
  );
}

function Choice({ label, selected, onPress, disabled }: { label: string; selected: boolean; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled && !selected}
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled: Boolean(disabled && !selected) }}
      accessibilityLabel={label}
      style={[styles.choice, selected && styles.choiceOn, disabled && !selected && styles.choiceOff]}
    >
      <AppText variant="small" style={[styles.bold, { color: selected ? colors.white : colors.navy }]}>{label}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.md, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, minHeight: 64 },
  icon: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.cloud, alignItems: "center", justifyContent: "center" },
  flex: { flex: 1, gap: 2 },
  bold: { fontWeight: "700" },
  segment: { flexDirection: "row", borderRadius: radius.lg, backgroundColor: colors.cloud, padding: 3, gap: 3 },
  choice: { minWidth: 56, minHeight: 44, borderRadius: radius.md, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.sm },
  choiceOn: { backgroundColor: colors.accentFill },
  choiceOff: { opacity: 0.4 },
});

export { RouteErrorBoundary as ErrorBoundary } from "../src/components/ui/route-error";
