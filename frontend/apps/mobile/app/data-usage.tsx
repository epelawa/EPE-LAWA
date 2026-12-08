/**
 * Data usage — what EPE LAWA used on this phone, by activity, per day and per
 * month, with a reset. Figures come from Android's own counters for this app
 * (see features/data/meter.ts); anything estimated is labelled as such.
 *
 * Savings: shown ONLY when this phone has measured the same activity with
 * Data Saver off and on for long enough. No measurement, no saving figure.
 */
import { useState } from "react";
import { Pressable, StyleSheet, Switch, View } from "react-native";
import { ScrollView } from "../src/components/ui/scroll";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing } from "../src/theme";
import { AppText } from "../src/components/ui/text";
import { Chip } from "../src/components/ui/chip";
import { DetailHeader, DETAIL_BAR_HEIGHT } from "../src/components/ui/detail-header";
import { confirmDialog, showToast } from "../src/components/ui/dialog";
import { haptic } from "../src/lib/haptics";
import { usePrefs } from "../src/features/library/prefs";
import { useDataUsage, sample } from "../src/features/data/meter";
import {
  CATEGORIES,
  CATEGORY_LABEL,
  MIN_RATE_SECONDS,
  RATED,
  dayKey,
  formatBytes,
  measuredRate,
  measuredSaving,
  monthKey,
  recentDays,
  recentMonths,
  totalOf,
  bucketFor,
  type Bucket,
  type UsageCategory,
} from "../src/features/data/usage-core";

const ICONS: Record<UsageCategory, keyof typeof Ionicons.glyphMap> = {
  news: "newspaper-outline",
  live: "videocam-outline",
  radio: "radio-outline",
  downloads: "download-outline",
  other: "sync-outline",
};
const TINT: Record<UsageCategory, string> = { news: colors.royalSteel, live: colors.live, radio: "#B9582B", downloads: "#258052", other: colors.silver };

function dayLabel(key: string, today: string): string {
  if (key === today) return "Today";
  const date = new Date(`${key}T12:00:00Z`);
  return date.toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

function monthLabel(key: string): string {
  return new Date(`${key}-15T12:00:00Z`).toLocaleDateString("en-NG", { month: "long", year: "numeric", timeZone: "UTC" });
}

function Breakdown({ bucket, estimated }: { bucket: Bucket; estimated: UsageCategory[] }) {
  const total = totalOf(bucket);
  return (
    <View style={styles.card}>
      <View style={styles.bar} accessible={false}>
        {total > 0
          ? CATEGORIES.filter((c) => bucket[c] > 0).map((c) => <View key={c} style={{ flex: bucket[c], backgroundColor: TINT[c] }} />)
          : <View style={{ flex: 1, backgroundColor: colors.hairline }} />}
      </View>
      {CATEGORIES.map((category) => (
        <View key={category} style={styles.line} accessibilityLabel={`${CATEGORY_LABEL[category]}: ${formatBytes(bucket[category])}`}>
          <Ionicons name={ICONS[category]} size={18} color={TINT[category]} />
          <AppText variant="body" style={{ flex: 1 }}>{CATEGORY_LABEL[category]}{estimated.includes(category) ? " (estimated)" : ""}</AppText>
          <AppText variant="subtitle">{formatBytes(bucket[category])}</AppText>
        </View>
      ))}
      <View style={[styles.line, styles.totalLine]}>
        <AppText variant="subtitle" style={{ flex: 1 }}>Total</AppText>
        <AppText variant="title">{formatBytes(total)}</AppText>
      </View>
    </View>
  );
}

export default function DataUsageScreen() {
  const insets = useSafeAreaInsets();
  const usage = useDataUsage((s) => s.usage);
  const measured = useDataUsage((s) => s.measured);
  const reset = useDataUsage((s) => s.reset);
  const dataSaver = usePrefs((s) => s.dataSaver);
  const setDataSaver = usePrefs((s) => s.setDataSaver);
  const onMobileData = usePrefs((s) => s.saverOnMobileData);
  const setOnMobileData = usePrefs((s) => s.setSaverOnMobileData);
  const cellular = usePrefs((s) => s.cellular);
  const [period, setPeriod] = useState<"day" | "month">("day");
  const now = Date.now();
  const today = dayKey(now);
  const key = period === "day" ? today : monthKey(now);
  const bucket = bucketFor(usage, key);
  const days = recentDays(usage, now, 7);
  const months = recentMonths(usage);
  const savings = RATED.map((category) => ({ category, saving: measuredSaving(usage, category) }));

  async function onReset() {
    const ok = await confirmDialog({ title: "Reset data usage?", message: "Clears every daily and monthly figure and the measured Data Saver results on this phone.", confirmLabel: "Reset", destructive: true, icon: "refresh-outline" });
    if (!ok) return;
    haptic.warning();
    reset();
    showToast("Data usage reset");
  }

  return (
    <View style={styles.screen}>
      <DetailHeader title="Data usage" />
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + DETAIL_BAR_HEIGHT + spacing.sm, paddingBottom: insets.bottom + spacing.xxl, paddingHorizontal: spacing.lg, gap: spacing.lg }} onScrollBeginDrag={sample}>
        <View style={styles.saverCard}>
          <View style={styles.saverRow}>
            <Ionicons name="leaf-outline" size={22} color={colors.success} />
            <AppText variant="title" style={{ flex: 1 }}>Data Saver</AppText>
            <Switch
              value={dataSaver}
              onValueChange={(v) => { haptic.select(); sample(); setDataSaver(v); }}
              trackColor={{ true: colors.cobalt, false: colors.hairline }}
              thumbColor={colors.white}
              accessibilityLabel="Data Saver"
            />
          </View>
          <AppText variant="caption" tone="soft">
            Smaller pictures, no video playing by itself (Live on Home plays at the lowest quality), lower-quality radio where we have it, stories kept longer instead of downloaded again, and no refreshing in the background.
          </AppText>
          <View style={styles.saverRow}>
            <AppText variant="body" style={{ flex: 1 }}>Turn on by itself on mobile data</AppText>
            <Switch
              value={onMobileData}
              onValueChange={(v) => { haptic.select(); sample(); setOnMobileData(v); }}
              trackColor={{ true: colors.cobalt, false: colors.hairline }}
              thumbColor={colors.white}
              accessibilityLabel="Turn on Data Saver by itself on mobile data"
            />
          </View>
          {!dataSaver && onMobileData && cellular ? <AppText variant="caption" tone="success">On now, because this phone is using mobile data.</AppText> : null}
        </View>

        <View style={styles.tabs}>
          <Chip label="Today" selected={period === "day"} onPress={() => setPeriod("day")} />
          <Chip label="This month" selected={period === "month"} onPress={() => setPeriod("month")} />
        </View>
        <Breakdown bucket={bucket} estimated={usage.estimated} />
        {(period === "day" ? usage.cellularDays[key] : usage.cellularMonths[key]) ? (
          <AppText variant="caption" tone="muted">Of this, {formatBytes((period === "day" ? usage.cellularDays[key] : usage.cellularMonths[key]) ?? 0)} was on mobile data; the rest on Wi-Fi.</AppText>
        ) : null}

        <View style={{ gap: spacing.sm }}>
          <AppText variant="label" tone="muted">Measured Data Saver results</AppText>
          <View style={styles.card}>
            {savings.map(({ category, saving }) => {
              const normal = measuredRate(usage, category, "normal");
              const saver = measuredRate(usage, category, "saver");
              return (
                <View key={category} style={styles.saving}>
                  <Ionicons name={ICONS[category]} size={18} color={TINT[category]} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <AppText variant="subtitle">{CATEGORY_LABEL[category]}</AppText>
                    {saving ? (
                      <AppText variant="caption" tone="soft">
                        {formatBytes(saving.normalPerHour)}/hour off → {formatBytes(saving.saverPerHour)}/hour on · measured on this phone over {Math.round(saving.normalSeconds / 60)} and {Math.round(saving.saverSeconds / 60)} minutes
                      </AppText>
                    ) : (
                      <AppText variant="caption" tone="muted">
                        Not measured yet{normal ? ` · off: ${formatBytes(normal)}/hour` : ""}{saver ? ` · on: ${formatBytes(saver)}/hour` : ""} — needs {Math.round(MIN_RATE_SECONDS[category] / 60)} minutes each with Data Saver off and on.
                      </AppText>
                    )}
                  </View>
                  {saving ? <AppText variant="title" style={{ color: saving.percent > 0 ? colors.success : colors.inkMuted }}>{saving.percent > 0 ? `−${saving.percent}%` : "0%"}</AppText> : null}
                </View>
              );
            })}
          </View>
          {!measured ? (
            <AppText variant="caption" tone="muted">This phone does not report per-app data, so figures come from what the app downloads itself, and radio and live video are estimated from how long you listened or watched. Savings are never shown from estimates.</AppText>
          ) : (
            <AppText variant="caption" tone="muted">Counted by Android for EPE LAWA only. Usage before this version, and data used by other apps, is not included.</AppText>
          )}
        </View>

        <View style={{ gap: spacing.sm }}>
          <AppText variant="label" tone="muted">Last 7 days</AppText>
          <View style={styles.card}>
            {days.map((day) => (
              <View key={day.key} style={styles.line}>
                <AppText variant="body" style={{ flex: 1 }}>{dayLabel(day.key, today)}</AppText>
                <AppText variant="subtitle">{formatBytes(totalOf(day.bucket))}</AppText>
              </View>
            ))}
          </View>
        </View>

        {months.length ? (
          <View style={{ gap: spacing.sm }}>
            <AppText variant="label" tone="muted">By month</AppText>
            <View style={styles.card}>
              {months.map((month) => (
                <View key={month.key} style={styles.line}>
                  <AppText variant="body" style={{ flex: 1 }}>{monthLabel(month.key)}</AppText>
                  <AppText variant="subtitle">{formatBytes(totalOf(month.bucket))}</AppText>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        <Pressable onPress={() => void onReset()} accessibilityRole="button" accessibilityLabel="Reset data usage" style={({ pressed }) => [styles.reset, pressed && { opacity: 0.8 }]}>
          <Ionicons name="refresh-outline" size={18} color={colors.danger} />
          <AppText variant="subtitle" style={{ color: colors.danger }}>Reset data usage</AppText>
        </Pressable>
        <AppText variant="caption" tone="muted" style={{ textAlign: "center" }}>Counting since {new Date(usage.since).toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" })}. Stays on this phone.</AppText>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  saverCard: { backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.lg, gap: spacing.sm },
  saverRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  tabs: { flexDirection: "row", gap: spacing.sm },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.lg, gap: spacing.sm },
  bar: { flexDirection: "row", height: 10, borderRadius: 5, overflow: "hidden", marginBottom: spacing.xs },
  line: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 32 },
  totalLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline, paddingTop: spacing.sm },
  saving: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 48 },
  reset: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.sm, minHeight: 48, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.dangerSoft, backgroundColor: colors.surface },
});

export { RouteErrorBoundary as ErrorBoundary } from "../src/components/ui/route-error";
