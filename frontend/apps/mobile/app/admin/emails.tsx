/**
 * Admin mode → Emails. Delivery of account emails (codes, resets, invitations)
 * for the last 7 days, the send queue, and the owner's Send now / Retry failed.
 */
import { useQuery } from "@tanstack/react-query";
import { View } from "react-native";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { staffRpc } from "../../src/features/admin/api";
import { Actions, AdminGate, AdminScreen, Card, Empty, Failed, Loading, Meta, Pill, Section, adminStyles, when } from "../../src/features/admin/ui";
import { useWebAction } from "../../src/features/admin/form";

type Overview = {
  counts: { sent: number; delivered: number; bounced: number; delayed: number; failed: number; issued: number; confirmed: number };
  queue: { queued: number; failed: number; sent: number };
  queue_rows: Array<{ id: number; kind: string; status: string; attempts: number; last_error: string | null; queued_at: string; recipient: string }>;
  by_purpose?: Array<{ purpose: string; sent: number; delivered: number; failed: number }>;
  can_send: boolean;
};
const KEY = ["admin", "emails"] as const;
const KIND: Record<string, string> = { verify: "Verification code", existing: "Existing-account notice", reset: "Password reset", invite: "Staff invitation", welcome: "Welcome", changed: "Password changed" };

export default function AdminEmails() {
  return (
    <AdminGate capability="audit.read">
      <Emails />
    </AdminGate>
  );
}

function Emails() {
  const data = useQuery({ queryKey: KEY, queryFn: () => staffRpc<Overview>("admin_email_overview", { p_since: new Date(Date.now() - 7 * 86_400_000).toISOString() }) });
  const { run, busy } = useWebAction([KEY]);
  const o = data.data;
  return (
    <AdminScreen title="Emails" subtitle="Account emails in the last 7 days" onRefresh={() => data.refetch()}>
      {data.isLoading ? <Loading /> : data.error ? <Failed error={data.error} onRetry={() => void data.refetch()} /> : !o ? <Empty title="No data" /> : (
        <>
          <Section title="Delivery">
            <Card>
              <View style={adminStyles.wrap}>
                <Pill label={`${o.counts.sent} sent`} tone="info" />
                <Pill label={`${o.counts.delivered} delivered`} tone="success" />
                <Pill label={`${o.counts.bounced} bounced`} tone={o.counts.bounced ? "danger" : "neutral"} />
                <Pill label={`${o.counts.failed} failed`} tone={o.counts.failed ? "danger" : "neutral"} />
                <Pill label={`${o.counts.delayed} delayed`} tone={o.counts.delayed ? "warning" : "neutral"} />
              </View>
              {o.by_purpose?.map((p) => <Meta key={p.purpose}>{p.purpose}: {p.sent} sent · {p.delivered} delivered · {p.failed} failed</Meta>)}
            </Card>
          </Section>
          <Section title="Send queue" note={o.can_send ? "Emails normally go out on their own within a minute." : "Only the owner can send the queue by hand."}>
            <Card>
              <View style={adminStyles.wrap}>
                <Pill label={`${o.queue.queued} waiting`} tone={o.queue.queued ? "warning" : "neutral"} />
                <Pill label={`${o.queue.failed} failed`} tone={o.queue.failed ? "danger" : "neutral"} />
              </View>
              {o.can_send ? (
                <Actions>
                  <Button label="Send now" size="sm" icon="send-outline" loading={busy === "send"} disabled={Boolean(busy) || !o.queue.queued} onPress={() => void run("emails.send", {}, { tag: "send" })} />
                  <Button label="Retry failed" size="sm" variant="secondary" loading={busy === "retry"} disabled={Boolean(busy) || !o.queue.failed} onPress={() => void run("emails.retry", {}, { tag: "retry" })} />
                </Actions>
              ) : null}
            </Card>
            {o.queue_rows.slice(0, 40).map((row) => (
              <Card key={row.id}>
                <View style={adminStyles.wrap}><Pill label={row.status} tone={row.status === "failed" ? "danger" : row.status === "sent" ? "success" : "warning"} /><Pill label={KIND[row.kind] ?? row.kind} /></View>
                <AppText variant="small">{row.recipient}</AppText>
                {row.last_error ? <Meta>Error: {row.last_error}</Meta> : null}
                <Meta>Queued {when(row.queued_at)} · {row.attempts} attempt{row.attempts === 1 ? "" : "s"}</Meta>
              </Card>
            ))}
          </Section>
        </>
      )}
    </AdminScreen>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
