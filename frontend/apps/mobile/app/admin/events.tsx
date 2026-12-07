/**
 * Admin mode → Events. Community event submissions: publish or reject (with a
 * note), and take a published event down. Runs the website's own decision, so
 * the publish alert and the public Events page refresh happen the same way.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { staffRpc } from "../../src/features/admin/api";
import { can, useAdminMode } from "../../src/features/admin/mode";
import { Actions, AdminGate, AdminScreen, Card, Empty, Failed, Loading, Meta, Pill, ReasonAction, Section, Segmented, when } from "../../src/features/admin/ui";
import { useWebAction } from "../../src/features/admin/form";

type EventRow = { id: string; slug: string; title: string; description: string | null; venue: string | null; category: string | null; starts_at: string; ends_at: string | null; status: string; created_at: string; submitter_name: string | null; submitter_email: string | null };
const KEY = ["admin", "events"] as const;

export default function AdminEvents() {
  return (
    <AdminGate>
      <Events />
    </AdminGate>
  );
}

function Events() {
  const capabilities = useAdminMode((s) => s.capabilities);
  const allowed = can(capabilities, "events.review") || can(capabilities, "article.publish");
  const [status, setStatus] = useState<"submitted" | "published" | "rejected">("submitted");
  const events = useQuery({
    queryKey: [...KEY, status],
    enabled: allowed,
    queryFn: async () => ((await staffRpc<EventRow[]>("staff_event_queue", { p_status: status, p_limit: 100 })) ?? []),
  });
  const { run, busy } = useWebAction([KEY]);
  if (!allowed) return <AdminScreen title="Events"><Empty icon="lock-closed-outline" title="Not part of your role" note="Events need event review or publishing access." /></AdminScreen>;
  const decide = (id: string, decision: "published" | "rejected", note = "") => run("events.decide", { event_id: id, decision, note }, { tag: id, rethrow: decision === "rejected", success: decision === "published" ? "Event published" : "Event rejected" });

  return (
    <AdminScreen title="Events" subtitle="Community events sent from the website and the app" onRefresh={() => events.refetch()}>
      <Segmented swipe value={status} onChange={setStatus} options={[{ value: "submitted", label: "Waiting", count: status === "submitted" ? events.data?.length : undefined }, { value: "published", label: "Published" }, { value: "rejected", label: "Rejected" }]} />
      {events.isLoading ? <Loading /> : events.error ? <Failed error={events.error} onRetry={() => void events.refetch()} /> : (
        <Section title={status === "submitted" ? "Waiting for a decision" : status === "published" ? "Published events" : "Rejected events"} count={events.data?.length ?? 0}>
          {!events.data?.length ? <Empty title={status === "submitted" ? "No events waiting" : "Nothing here"} /> : null}
          {events.data?.map((event) => (
            <Card key={event.id}>
              {event.category ? <Pill label={event.category} /> : null}
              <AppText variant="subtitle">{event.title}</AppText>
              <Meta>{new Date(event.starts_at).toLocaleString()}{event.venue ? ` · ${event.venue}` : ""}</Meta>
              {event.description ? <AppText variant="small" tone="muted" numberOfLines={6}>{event.description}</AppText> : null}
              <Meta>{event.submitter_name ? `From ${event.submitter_name}` : "From a reader"}{event.submitter_email ? ` (${event.submitter_email})` : ""} · {when(event.created_at)}</Meta>
              <Actions>
                {event.status === "submitted" ? <Button label="Publish" size="sm" icon="checkmark-circle-outline" loading={busy === event.id} disabled={Boolean(busy)} onPress={() => void decide(event.id, "published")} /> : null}
                {event.status !== "rejected" ? <ReasonAction label={event.status === "published" ? "Take down" : "Reject"} variant="danger" minLength={2} placeholder="Shown to the member who sent it: e.g. missing date" onSubmit={async (note) => { await decide(event.id, "rejected", note); }} /> : null}
              </Actions>
            </Card>
          ))}
        </Section>
      )}
    </AdminScreen>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
