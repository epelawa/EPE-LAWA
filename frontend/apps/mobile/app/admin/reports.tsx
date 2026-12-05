/**
 * Admin mode → Reader reports. Story corrections sent from article pages and
 * place suggestions for the Epe map, each shown only to roles that review them.
 */
import { useState } from "react";
import { View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "../../src/lib/supabase";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { confirmDialog, showToast } from "../../src/components/ui/dialog";
import { haptic } from "../../src/lib/haptics";
import { adminErrorText, staffRows, staffRpc } from "../../src/features/admin/api";
import { can, useAdminMode } from "../../src/features/admin/mode";
import { ADMIN_KEY } from "../../src/features/admin/queries";
import { Actions, AdminGate, AdminScreen, Card, Empty, Failed, Loading, Meta, Pill, ReasonAction, Section, Segmented, adminStyles, when } from "../../src/features/admin/ui";

type Correction = { id: string; reason: string; status: string; resolution_note: string | null; created_at: string; reporter_name: string | null; articles: { slug: string } | null };
type Suggestion = { id: string; place_name: string; details: string | null; directions_query: string | null; source_note: string | null; source_url: string | null; submitted_at: string };

export default function AdminReports() {
  return (
    <AdminGate capability="admin.access">
      <Reports />
    </AdminGate>
  );
}

function Reports() {
  const capabilities = useAdminMode((s) => s.capabilities);
  const stories = can(capabilities, "article.review");
  const map = can(capabilities, "map.review");
  const [tab, setTab] = useState<"stories" | "map">(stories ? "stories" : "map");
  const client = useQueryClient();
  const corrections = useQuery({
    queryKey: ["admin", "corrections"],
    queryFn: () => staffRows<Correction>(supabase().from("article_correction_reports").select("id,reason,status,resolution_note,created_at,reporter_name,articles(slug)").eq("status", "open").order("created_at", { ascending: true }).limit(100) as never),
    enabled: stories,
  });
  const suggestions = useQuery({
    queryKey: ["admin", "map-suggestions"],
    queryFn: () => staffRows<Suggestion>(supabase().from("map_correction_submissions").select("id,place_name,details,directions_query,source_note,source_url,submitted_at").eq("status", "pending").order("submitted_at").limit(100) as never),
    enabled: map,
  });
  const done = async (message: string, refetch: () => Promise<unknown>) => {
    haptic.success();
    showToast(message, { icon: "checkmark-circle-outline" });
    await Promise.all([refetch(), client.invalidateQueries({ queryKey: ADMIN_KEY })]);
  };

  if (!stories && !map) return <AdminScreen title="Reader reports"><Empty icon="lock-closed-outline" title="Not part of your role" note="Story corrections need article review access; map suggestions need map review access." /></AdminScreen>;

  const tabs = [stories ? { value: "stories" as const, label: "Story corrections", count: corrections.data?.length } : null, map ? { value: "map" as const, label: "Map suggestions", count: suggestions.data?.length } : null].filter((t): t is NonNullable<typeof t> => t !== null);

  return (
    <AdminScreen title="Reader reports" subtitle="Corrections and map suggestions from readers" onRefresh={() => Promise.all([stories ? corrections.refetch() : null, map ? suggestions.refetch() : null])}>
      {tabs.length > 1 ? <Segmented value={tab} onChange={setTab} options={tabs} /> : null}
      {tab === "stories" && stories ? (
        corrections.isLoading ? <Loading /> : corrections.error ? <Failed error={corrections.error} onRetry={() => void corrections.refetch()} /> : (
          <Section title="Story corrections" note="Fix the story in the Newsroom on the website, then mark it resolved here." count={corrections.data?.length ?? 0}>
            {!corrections.data?.length ? <Empty title="No corrections waiting" /> : null}
            {corrections.data?.map((report) => (
              <Card key={report.id}>
                {report.articles?.slug ? <Pill label={`/news/${report.articles.slug}`} tone="info" icon="newspaper-outline" /> : null}
                <View style={adminStyles.quote}><AppText variant="body">{report.reason}</AppText></View>
                <Meta>{report.reporter_name ? `From ${report.reporter_name} · ` : ""}{when(report.created_at)}</Meta>
                <Actions>
                  <ReasonAction label="Resolved" variant="primary" icon="checkmark-circle-outline" minLength={2} maxLength={2000} placeholder="Corrected the date in paragraph 2" onSubmit={async (note) => { await staffRpc("staff_resolve_correction", { p_report_id: report.id, p_status: "resolved", p_note: note }); await done("Marked resolved", corrections.refetch); }} />
                  <Button label="Dismiss" size="sm" variant="ghost" onPress={() => void confirmDialog({ title: "Dismiss this report?", message: "Use this when the story is already correct.", confirmLabel: "Dismiss", icon: "close-circle-outline" }).then(async (ok) => {
                    if (!ok) return;
                    try { await staffRpc("staff_resolve_correction", { p_report_id: report.id, p_status: "dismissed", p_note: null }); await done("Report dismissed", corrections.refetch); } catch (e) { showToast(adminErrorText(e), { icon: "alert-circle-outline" }); }
                  })} />
                </Actions>
              </Card>
            ))}
          </Section>
        )
      ) : null}
      {tab === "map" && map ? (
        suggestions.isLoading ? <Loading /> : suggestions.error ? <Failed error={suggestions.error} onRetry={() => void suggestions.refetch()} /> : (
          <Section title="Map suggestions" note="Approving adds or updates the place on the Epe map as sent." count={suggestions.data?.length ?? 0}>
            {!suggestions.data?.length ? <Empty title="No map suggestions waiting" /> : null}
            {suggestions.data?.map((row) => {
              const decide = async (decision: "approve" | "reject") => {
                try {
                  await staffRpc("map_correction_decide", {
                    p_submission_id: row.id, p_decision: decision, p_place_name: row.place_name.slice(0, 180), p_details: (row.details ?? "").slice(0, 4000),
                    p_directions_query: (row.directions_query ?? "").slice(0, 500), p_latitude: null, p_longitude: null,
                    p_source_note: (row.source_note ?? "").slice(0, 1200), p_source_url: (row.source_url ?? "").slice(0, 2000),
                  });
                  await done(decision === "approve" ? "Added to the map" : "Suggestion rejected", suggestions.refetch);
                } catch (e) {
                  showToast(adminErrorText(e), { icon: "alert-circle-outline" });
                }
              };
              return (
                <Card key={row.id}>
                  <AppText variant="subtitle">{row.place_name}</AppText>
                  {row.details ? <AppText variant="small" tone="muted">{row.details}</AppText> : null}
                  {row.directions_query ? <Meta>Directions: {row.directions_query}</Meta> : null}
                  {row.source_note ? <Meta>Source: {row.source_note}</Meta> : null}
                  <Meta>Sent {when(row.submitted_at)}</Meta>
                  <Actions>
                    <Button label="Approve" size="sm" icon="checkmark-circle-outline" onPress={() => void decide("approve")} />
                    <Button label="Reject" size="sm" variant="secondary" onPress={() => void confirmDialog({ title: "Reject this suggestion?", confirmLabel: "Reject", destructive: true, icon: "close-circle-outline" }).then((ok) => { if (ok) void decide("reject"); })} />
                  </Actions>
                  <Meta>To fix the wording or add map coordinates first, use Map suggestions on the website.</Meta>
                </Card>
              );
            })}
          </Section>
        )
      ) : null}
    </AdminScreen>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
