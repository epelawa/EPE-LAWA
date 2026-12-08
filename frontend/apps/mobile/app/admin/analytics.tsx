/**
 * Admin mode → Analytics. Readers, story views, business clicks, new members
 * and community activity for the last 7, 30 or 90 days, plus the top stories.
 */
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { colors, radius } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { staffRpc } from "../../src/features/admin/api";
import { can, useAdminMode } from "../../src/features/admin/mode";
import { AdminGate, AdminScreen, Card, Empty, Failed, Loading, Meta, Section, Segmented } from "../../src/features/admin/ui";

type Point = { day: string; metric: string; total: number };
const LABELS: Record<string, string> = {
  article_views: "Story views", business_clicks: "Business clicks", new_members: "New members", forum_threads: "Old forum topics (archived)",
  forum_posts: "Old forum replies (archived)", event_submissions: "Events sent", radio_song_requests: "Song requests",
};

export default function AdminAnalytics() {
  return (
    <AdminGate>
      <Analytics />
    </AdminGate>
  );
}

function Analytics() {
  const capabilities = useAdminMode((s) => s.capabilities);
  const allowed = ["article.publish", "business.review", "moderation.review"].some((c) => can(capabilities, c as never));
  const [days, setDays] = useState<"7" | "30" | "90">("30");
  const data = useQuery({
    queryKey: ["admin", "analytics", days],
    enabled: allowed,
    queryFn: async () => {
      const p = { p_days: Number(days) };
      const [series, engagement, top, visitors, total] = await Promise.all([
        staffRpc<Point[]>("staff_analytics_timeseries", p),
        staffRpc<Point[]>("staff_analytics_engagement", p),
        staffRpc<Array<{ article_id: string; slug: string; title: string; view_count: number }>>("staff_analytics_top_articles", { ...p, p_limit: 10 }),
        staffRpc<Array<{ day: string; unique_visitors: number }>>("staff_analytics_visitors", p),
        staffRpc<number>("staff_analytics_visitor_total", p),
      ]);
      return { points: [...(series ?? []), ...(engagement ?? [])], top: top ?? [], visitors: visitors ?? [], total: Number(total ?? 0) };
    },
  });
  if (!allowed) return <AdminScreen title="Analytics"><Empty icon="lock-closed-outline" title="Not part of your role" /></AdminScreen>;
  const metrics = Object.keys(LABELS).map((metric) => {
    const rows = (data.data?.points ?? []).filter((p) => p.metric === metric).sort((a, b) => a.day.localeCompare(b.day));
    return { metric, rows, sum: rows.reduce((n, r) => n + Number(r.total), 0) };
  });
  return (
    <AdminScreen title="Analytics" subtitle="How readers use EPE LAWA" onRefresh={() => data.refetch()}>
      <Segmented value={days} onChange={setDays} options={[{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" }]} />
      {data.isLoading ? <Loading /> : data.error ? <Failed error={data.error} onRetry={() => void data.refetch()} /> : (
        <>
          <Section title="Readers">
            <Card>
              <AppText variant="display">{data.data!.total.toLocaleString()}</AppText>
              <Meta>Different readers in the last {days} days</Meta>
              <Bars values={data.data!.visitors.map((v) => Number(v.unique_visitors))} />
            </Card>
          </Section>
          <Section title="Activity">
            {metrics.map((m) => (
              <Card key={m.metric}>
                <View style={styles.head}><AppText variant="subtitle">{LABELS[m.metric]}</AppText><AppText variant="title">{m.sum.toLocaleString()}</AppText></View>
                <Bars values={m.rows.map((r) => Number(r.total))} />
              </Card>
            ))}
          </Section>
          <Section title="Most-read stories">
            <Card>
              {!data.data!.top.length ? <Meta>No views yet.</Meta> : null}
              {data.data!.top.map((story, index) => (
                <View key={story.article_id} style={styles.head}>
                  <AppText variant="small" style={styles.flex} numberOfLines={2}>{index + 1}. {story.title}</AppText>
                  <AppText variant="small" tone="muted">{Number(story.view_count).toLocaleString()}</AppText>
                </View>
              ))}
            </Card>
          </Section>
        </>
      )}
    </AdminScreen>
  );
}

/** A tiny bar chart: one bar per day. */
function Bars({ values }: { values: number[] }) {
  const max = Math.max(1, ...values);
  if (!values.length) return <Meta>No data yet.</Meta>;
  return (
    <View style={styles.bars} accessibilityLabel={`Daily values, highest ${max}`}>
      {values.map((value, index) => <View key={index} style={[styles.bar, { height: `${Math.max(4, (value / max) * 100)}%` }]} />)}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  flex: { flex: 1 },
  bars: { flexDirection: "row", alignItems: "flex-end", height: 64, gap: 2 },
  bar: { flex: 1, backgroundColor: colors.accentFill, borderTopLeftRadius: radius.sm / 3, borderTopRightRadius: radius.sm / 3, minWidth: 2 },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
