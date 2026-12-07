/**
 * Admin mode → Activity logs. Sign-ins and staff actions for a chosen period,
 * with the AI summaries of each admin's activity.
 */
import { useState } from "react";
import { View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "../../src/lib/supabase";
import { AppText } from "../../src/components/ui/text";
import { staffRows, staffRpc } from "../../src/features/admin/api";
import { AdminGate, AdminScreen, Card, Empty, Failed, Loading, Meta, Pill, Section, Segmented, adminStyles, when } from "../../src/features/admin/ui";

type Entry = { id: number; created_at: string; actor_email: string | null; actor_kind: string; action: string; resource_type: string | null; outcome: string };
type Summary = { id: string; actor_email: string | null; period_start: string; period_end: string; summary: string };
const RANGES = { day: 1, week: 7, month: 30 } as const;

export default function AdminLogs() {
  return (
    <AdminGate capability="admin.access">
      <Logs />
    </AdminGate>
  );
}

function Logs() {
  const [range, setRange] = useState<keyof typeof RANGES>("day");
  const [tab, setTab] = useState<"events" | "summaries">("events");
  const since = new Date(Date.now() - RANGES[range] * 86_400_000).toISOString();
  const data = useQuery({
    queryKey: ["admin", "logs", range],
    queryFn: async () => {
      const until = new Date(Date.now() + 60_000).toISOString();
      const [feed, summaries] = await Promise.all([
        staffRpc<Entry[]>("admin_audit_feed", { p_since: since, p_until: until, p_actor: null }),
        staffRows<Summary>(supabase().from("admin_activity_summaries").select("id,actor_email,period_start,period_end,summary").gte("period_start", since).order("period_start", { ascending: false }).limit(50) as never),
      ]);
      return { feed: (feed ?? []).slice(0, 300), summaries };
    },
  });
  return (
    <AdminScreen title="Activity logs" subtitle="Sign-ins and staff actions" onRefresh={() => data.refetch()}>
      <Segmented value={range} onChange={setRange} options={[{ value: "day", label: "24 hours" }, { value: "week", label: "7 days" }, { value: "month", label: "30 days" }]} />
      <Segmented swipe value={tab} onChange={setTab} options={[{ value: "events", label: "Events", count: data.data?.feed.length }, { value: "summaries", label: "Summaries", count: data.data?.summaries.length }]} />
      {data.isLoading ? <Loading /> : data.error ? <Failed error={data.error} onRetry={() => void data.refetch()} /> : tab === "events" ? (
        <Section title="Events" note="Newest first. Up to 300 shown; the website has the full list and filters.">
          {!data.data?.feed.length ? <Empty title="Nothing recorded in this period" /> : null}
          <Card>
            {data.data?.feed.map((e) => (
              <View key={e.id} style={{ gap: 2, paddingVertical: 6 }}>
                <View style={adminStyles.wrap}>
                  <Pill label={e.outcome} tone={e.outcome === "success" || e.outcome === "ok" ? "success" : e.outcome === "denied" || e.outcome === "failure" ? "danger" : "neutral"} />
                  {e.resource_type ? <Pill label={e.resource_type} /> : null}
                </View>
                <AppText variant="small">{e.action.replace(/[._]/g, " ")}</AppText>
                <Meta>{e.actor_email ?? e.actor_kind} · {when(e.created_at)}</Meta>
              </View>
            ))}
          </Card>
        </Section>
      ) : (
        <Section title="AI summaries">
          {!data.data?.summaries.length ? <Empty title="No summaries in this period" /> : null}
          {data.data?.summaries.map((s) => (
            <Card key={s.id}>
              <AppText variant="subtitle">{s.actor_email ?? "Admin"}</AppText>
              <Meta>{new Date(s.period_start).toLocaleString()} – {new Date(s.period_end).toLocaleTimeString()}</Meta>
              <AppText variant="small">{s.summary}</AppText>
            </Card>
          ))}
        </Section>
      )}
    </AdminScreen>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
