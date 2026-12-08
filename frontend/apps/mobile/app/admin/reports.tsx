/**
 * Admin mode → Reader reports. Story corrections sent from article pages and
 * place suggestions for the Epe map, each shown only to roles that review them.
 */
import { useState } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "../../src/lib/supabase";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { confirmDialog, showToast } from "../../src/components/ui/dialog";
import { haptic } from "../../src/lib/haptics";
import { adminErrorText, staffRows, staffRpc } from "../../src/features/admin/api";
import { can, useAdminMode } from "../../src/features/admin/mode";
import { ADMIN_KEY } from "../../src/features/admin/queries";
import { Field } from "../../src/features/admin/form";
import { Actions, AdminGate, AdminScreen, Card, DraftRestored, Empty, Failed, Loading, Meta, Pill, ReasonAction, Section, Segmented, adminStyles, when } from "../../src/features/admin/ui";
import { useFormDraft } from "../../src/lib/form-drafts";

type Correction = { id: string; reason: string; status: string; resolution_note: string | null; created_at: string; reporter_name: string | null; articles: { id: string; slug: string } | null };
type Suggestion = { id: string; place_name: string; details: string | null; directions_query: string | null; source_note: string | null; source_url: string | null; submitted_at: string };

export default function AdminReports() {
  return (
    <AdminGate>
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
  const router = useRouter();
  const corrections = useQuery({
    queryKey: ["admin", "corrections"],
    queryFn: () => staffRows<Correction>(supabase().from("article_correction_reports").select("id,reason,status,resolution_note,created_at,reporter_name,articles(id,slug)").eq("status", "open").order("created_at", { ascending: true }).limit(100) as never),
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
      {tabs.length > 1 ? <Segmented swipe value={tab} onChange={setTab} options={tabs} /> : null}
      {tab === "stories" && stories ? (
        corrections.isLoading ? <Loading /> : corrections.error ? <Failed error={corrections.error} onRetry={() => void corrections.refetch()} /> : (
          <Section title="Story corrections" note="Tap Edit story to fix it here, then mark the report resolved." count={corrections.data?.length ?? 0}>
            {!corrections.data?.length ? <Empty title="No corrections waiting" /> : null}
            {corrections.data?.map((report) => (
              <Card key={report.id}>
                {report.articles?.slug ? <Pill label={`/news/${report.articles.slug}`} tone="info" icon="newspaper-outline" /> : null}
                <View style={adminStyles.quote}><AppText variant="body">{report.reason}</AppText></View>
                <Meta>{report.reporter_name ? `From ${report.reporter_name} · ` : ""}{when(report.created_at)}</Meta>
                <Actions>
                  {report.articles?.id ? <Button label="Edit story" size="sm" variant="secondary" icon="create-outline" onPress={() => router.push(`/admin/story?id=${report.articles!.id}` as never)} /> : null}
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
            {suggestions.data?.map((row) => <SuggestionCard key={row.id} row={row} onDone={(message) => done(message, suggestions.refetch)} />)}
          </Section>
        )
      ) : null}
    </AdminScreen>
  );
}

/** One map suggestion. Staff can fix the wording and add coordinates before approving. */
function SuggestionCard({ row, onDone }: { row: Suggestion; onDone: (message: string) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [placeName, setPlaceName] = useState(row.place_name);
  const [details, setDetails] = useState(row.details ?? "");
  const [directions, setDirections] = useState(row.directions_query ?? "");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [sourceNote, setSourceNote] = useState(row.source_note ?? "");
  const [sourceUrl, setSourceUrl] = useState(row.source_url ?? "");
  // Edits survive leaving the app; the card reopens in edit mode with them.
  const draft = useFormDraft(`admin-suggestion:${row.id}`, { placeName, details, directions, latitude, longitude, sourceNote, sourceUrl }, (saved) => {
    setPlaceName(saved.placeName ?? row.place_name); setDetails(saved.details ?? ""); setDirections(saved.directions ?? ""); setLatitude(saved.latitude ?? "");
    setLongitude(saved.longitude ?? ""); setSourceNote(saved.sourceNote ?? ""); setSourceUrl(saved.sourceUrl ?? ""); setEditing(true);
  });
  const lat = latitude.trim() ? Number(latitude) : null;
  const lng = longitude.trim() ? Number(longitude) : null;
  const coordsBad = (lat !== null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) || (lng !== null && (!Number.isFinite(lng) || lng < -180 || lng > 180)) || ((lat === null) !== (lng === null));
  const urlBad = Boolean(sourceUrl.trim()) && !/^https:\/\//.test(sourceUrl.trim());
  const decide = async (decision: "approve" | "reject") => {
    setBusy(true);
    try {
      await staffRpc("map_correction_decide", {
        p_submission_id: row.id, p_decision: decision, p_place_name: placeName.trim().slice(0, 180), p_details: details.trim().slice(0, 4000),
        p_directions_query: directions.trim().slice(0, 500), p_latitude: lat, p_longitude: lng,
        p_source_note: sourceNote.trim().slice(0, 1200), p_source_url: sourceUrl.trim().slice(0, 2000),
      });
      draft.clear();
      await onDone(decision === "approve" ? "Added to the map" : "Suggestion rejected");
    } catch (e) {
      showToast(adminErrorText(e), { icon: "alert-circle-outline" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      {draft.restored ? <DraftRestored onDiscard={draft.discard} /> : null}
      {editing ? (
        <>
          <Field label="Place name" value={placeName} onChangeText={setPlaceName} maxLength={180} />
          <Field label="Details" value={details} onChangeText={setDetails} multiline maxLength={4000} />
          <Field label="Directions search" hint="What to type into a maps app to find it." value={directions} onChangeText={setDirections} maxLength={500} />
          <View style={adminStyles.row}>
            <View style={{ flex: 1 }}><Field label="Latitude" value={latitude} onChangeText={setLatitude} keyboardType="numbers-and-punctuation" placeholder="6.5841" /></View>
            <View style={{ flex: 1 }}><Field label="Longitude" value={longitude} onChangeText={setLongitude} keyboardType="numbers-and-punctuation" placeholder="3.9834" /></View>
          </View>
          {coordsBad ? <Meta>Enter both coordinates as numbers (latitude −90 to 90, longitude −180 to 180), or leave both empty.</Meta> : null}
          <Field label="Source note" value={sourceNote} onChangeText={setSourceNote} multiline maxLength={1200} />
          <Field label="Source link (https)" value={sourceUrl} onChangeText={setSourceUrl} autoCapitalize="none" keyboardType="url" maxLength={2000} error={urlBad ? "The link must start with https://" : null} />
        </>
      ) : (
        <>
          <AppText variant="subtitle">{placeName}</AppText>
          {details ? <AppText variant="small" tone="muted">{details}</AppText> : null}
          {directions ? <Meta>Directions: {directions}</Meta> : null}
          {sourceNote ? <Meta>Source: {sourceNote}</Meta> : null}
          <Meta>Sent {when(row.submitted_at)}</Meta>
        </>
      )}
      <Actions>
        <Button label="Approve" size="sm" icon="checkmark-circle-outline" loading={busy} disabled={busy || placeName.trim().length < 2 || coordsBad || urlBad} onPress={() => void decide("approve")} />
        <Button label={editing ? "Done editing" : "Edit first"} size="sm" variant="secondary" icon="create-outline" onPress={() => setEditing(!editing)} />
        <Button label="Reject" size="sm" variant="ghost" disabled={busy} onPress={() => void confirmDialog({ title: "Reject this suggestion?", confirmLabel: "Reject", destructive: true, icon: "close-circle-outline" }).then((ok) => { if (ok) void decide("reject"); })} />
      </Actions>
    </Card>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
