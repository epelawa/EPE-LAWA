/**
 * Admin mode → Support. Help requests from the public Support page, newest
 * activity first. "Needs a reply" is the default view.
 */
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { AppText } from "../../../src/components/ui/text";
import { staffRpc } from "../../../src/features/admin/api";
import { AUTHOR, SUPPORT_CATEGORY, SUPPORT_FILTERS, priorityTone, statusInfo, type SupportFilter, type TicketRow } from "../../../src/features/admin/support";
import { AdminGate, AdminScreen, Card, Empty, Failed, Loading, Meta, Pill, Section, Segmented, adminStyles, when } from "../../../src/features/admin/ui";

export default function AdminSupport() {
  return (
    <AdminGate capability="moderation.review">
      <Tickets />
    </AdminGate>
  );
}

function Tickets() {
  const router = useRouter();
  const [filter, setFilter] = useState<SupportFilter>("attention");
  const list = useQuery({ queryKey: ["admin", "support", filter], queryFn: () => staffRpc<TicketRow[]>("staff_support_list", { p_status: filter }) });
  const rows = Array.isArray(list.data) ? list.data : [];
  return (
    <AdminScreen title="Support" subtitle="Help requests from readers" onRefresh={() => list.refetch()}>
      <Segmented swipe value={filter} onChange={setFilter} options={SUPPORT_FILTERS.map((f) => ({ value: f.value, label: f.label }))} />
      {list.isLoading ? <Loading /> : list.error ? <Failed error={list.error} onRetry={() => void list.refetch()} /> : (
        <Section title={SUPPORT_FILTERS.find((f) => f.value === filter)?.label ?? "Tickets"} note="The AI assistant answers simple questions; tickets it hands over say “Needs staff”." count={rows.length}>
          {!rows.length ? <Empty title="No tickets here" /> : null}
          {rows.map((row) => {
            const status = statusInfo(row.status);
            return (
              <Pressable key={row.id} accessibilityRole="button" accessibilityLabel={`${row.reference}: ${row.subject}. ${status.label}`} onPress={() => router.push(`/admin/support/${row.id}` as never)}>
                {({ pressed }) => (
                  <Card style={pressed ? adminStyles.pressedCard : undefined} tone={row.needs_human ? "danger" : undefined}>
                    <View style={adminStyles.wrap}>
                      <Pill label={status.label} tone={status.tone} />
                      {row.priority !== "normal" ? <Pill label={row.priority} tone={priorityTone(row.priority)} /> : null}
                      {row.needs_human ? <Pill label="Needs staff" tone="danger" icon="person-outline" /> : null}
                    </View>
                    <AppText variant="subtitle" numberOfLines={2}>{row.subject}</AppText>
                    <Meta>{row.reference} · {row.requester_name} · {SUPPORT_CATEGORY[row.category] ?? "General"}</Meta>
                    {row.ai_summary ? <AppText variant="small" tone="muted" numberOfLines={3}>{row.ai_summary}</AppText> : null}
                    <Meta>{row.message_count} message{row.message_count === 1 ? "" : "s"} · last from {AUTHOR[row.last_author ?? ""] ?? "—"} · {when(row.last_message_at)}</Meta>
                  </Card>
                )}
              </Pressable>
            );
          })}
        </Section>
      )}
    </AdminScreen>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../../src/components/ui/route-error";
