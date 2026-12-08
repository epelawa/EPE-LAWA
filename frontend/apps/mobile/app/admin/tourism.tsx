/**
 * Admin mode → Tourism. Places sent by readers: publish (after checking where it
 * came from and who owns the photo), ask for changes, or reject.
 */
import { useState } from "react";
import { Linking, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "../../src/lib/supabase";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { confirmDialog } from "../../src/components/ui/dialog";
import { staffRows } from "../../src/features/admin/api";
import { Actions, AdminGate, AdminScreen, Card, DraftRestored, Empty, Failed, Loading, Meta, Section, adminStyles, when } from "../../src/features/admin/ui";
import { useFormDraft } from "../../src/lib/form-drafts";
import { Field, useWebAction, YesNo } from "../../src/features/admin/form";

type Submission = { id: string; name: string; description: string; visitor_context: string | null; visit_details: string | null; source_citation: string | null; source_url: string | null; media_url: string | null; media_rights: string | null; submitted_at: string; submitter_name: string | null };
const KEY = ["admin", "tourism"] as const;
const slugify = (value: string) => value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);

export default function AdminTourism() {
  return (
    <AdminGate capability="tourism.review">
      <Tourism />
    </AdminGate>
  );
}

function Tourism() {
  const list = useQuery({
    queryKey: KEY,
    queryFn: () => staffRows<Submission>(supabase().from("tourism_submissions").select("id,name,description,visitor_context,visit_details,source_citation,source_url,media_url,media_rights,submitted_at,submitter_name").eq("status", "pending").order("submitted_at").limit(100) as never),
  });
  const { run, busy } = useWebAction([KEY]);
  return (
    <AdminScreen title="Tourism" subtitle="Places to visit, sent by readers" onRefresh={() => list.refetch()}>
      {list.isLoading ? <Loading /> : list.error ? <Failed error={list.error} onRetry={() => void list.refetch()} /> : (
        <Section title="Waiting for review" count={list.data?.length ?? 0}>
          {!list.data?.length ? <Empty title="Nothing waiting" /> : null}
          {list.data?.map((row) => <SubmissionCard key={row.id} row={row} busy={busy} run={run} />)}
        </Section>
      )}
    </AdminScreen>
  );
}

function SubmissionCard({ row, busy, run }: { row: Submission; busy: string | null; run: ReturnType<typeof useWebAction>["run"] }) {
  const [open, setOpen] = useState(false);
  const [slug, setSlug] = useState(slugify(row.name));
  const [location, setLocation] = useState("");
  const [directions, setDirections] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [hours, setHours] = useState("");
  const [price, setPrice] = useState("");
  const [access, setAccess] = useState("");
  const [provenance, setProvenance] = useState(false);
  const [rights, setRights] = useState(false);
  // Typed details survive leaving the app; the card reopens with them. The two checks are not restored on purpose.
  const draft = useFormDraft(`admin-tourism:${row.id}`, { slug, location, directions, latitude, longitude, hours, price, access }, (saved) => {
    setSlug(saved.slug ?? slugify(row.name)); setLocation(saved.location ?? ""); setDirections(saved.directions ?? ""); setLatitude(saved.latitude ?? "");
    setLongitude(saved.longitude ?? ""); setHours(saved.hours ?? ""); setPrice(saved.price ?? ""); setAccess(saved.access ?? ""); setOpen(true);
  });
  const coordsBad = [latitude, longitude].some((v) => v.trim() && !Number.isFinite(Number(v)));
  const problem = !/^[a-z0-9-]{2,80}$/.test(slug) ? "The web address may use lower-case letters, numbers and dashes." : coordsBad ? "Coordinates must be numbers." : !provenance || !rights ? "Confirm where it came from and the photo rights before publishing." : null;
  const decide = (decision: "published" | "needs_revision" | "rejected") => run("tourism.decide", {
    submission_id: row.id, decision, provenance_verified: provenance ? "yes" : "", rights_verified: rights ? "yes" : "", slug,
    location_label: location, directions_query: directions, latitude, longitude, opening_hours: hours, price_details: price, access_details: access,
  }, { tag: row.id, success: decision === "published" ? "Published to Tourism" : decision === "rejected" ? "Rejected" : "Sent back for changes" }).then((result) => { if (result) draft.clear(); return result; });
  return (
    <Card>
      <AppText variant="subtitle">{row.name}</AppText>
      {draft.restored ? <DraftRestored onDiscard={draft.discard} /> : null}
      <AppText variant="small" tone="muted" numberOfLines={open ? undefined : 6}>{row.description}</AppText>
      {row.visit_details ? <Meta>Visiting: {row.visit_details}</Meta> : null}
      {row.source_citation ? <Meta>Source: {row.source_citation}</Meta> : null}
      {row.media_rights ? <Meta>Photo rights: {row.media_rights}</Meta> : null}
      {/* Check the cited source and the submitted photo before confirming them. Only https links open. */}
      {httpsLink(row.source_url) ? <AppText variant="small" tone="accent" onPress={() => void Linking.openURL(httpsLink(row.source_url)!)} accessibilityRole="link">Open the source ↗</AppText> : null}
      {httpsLink(row.media_url) ? <AppText variant="small" tone="accent" onPress={() => void Linking.openURL(httpsLink(row.media_url)!)} accessibilityRole="link">View the submitted photo ↗</AppText> : null}
      <Meta>{row.submitter_name ? `From ${row.submitter_name} · ` : ""}{when(row.submitted_at)}</Meta>
      {open ? (
        <>
          <Field label="Web address" hint={`epelawa.com/tourism/${slug || "…"}`} value={slug} onChangeText={(v) => setSlug(slugify(v))} autoCapitalize="none" maxLength={80} />
          <Field label="Location" value={location} onChangeText={setLocation} maxLength={300} placeholder="Lekki Lagoon shore, Epe" />
          <Field label="Directions search" value={directions} onChangeText={setDirections} maxLength={300} />
          <View style={adminStyles.row}>
            <View style={{ flex: 1 }}><Field label="Latitude" value={latitude} onChangeText={setLatitude} keyboardType="numbers-and-punctuation" /></View>
            <View style={{ flex: 1 }}><Field label="Longitude" value={longitude} onChangeText={setLongitude} keyboardType="numbers-and-punctuation" /></View>
          </View>
          <Field label="Opening hours" value={hours} onChangeText={setHours} maxLength={1000} />
          <Field label="Price" value={price} onChangeText={setPrice} maxLength={1000} />
          <Field label="Access" value={access} onChangeText={setAccess} maxLength={1000} placeholder="Boat only / wheelchair friendly" />
          <YesNo label="I checked where this came from" value={provenance} onChange={setProvenance} />
          <YesNo label="The photo may be published" value={rights} onChange={setRights} />
          {problem ? <Meta>{problem}</Meta> : null}
        </>
      ) : null}
      <Actions>
        {open ? <Button label="Publish" size="sm" icon="checkmark-circle-outline" loading={busy === row.id} disabled={Boolean(busy) || Boolean(problem)} onPress={() => void decide("published")} /> : <Button label="Review & publish" size="sm" icon="create-outline" onPress={() => setOpen(true)} />}
        <Button label="Ask for changes" size="sm" variant="secondary" disabled={Boolean(busy)} onPress={() => void decide("needs_revision")} />
        <Button label="Reject" size="sm" variant="ghost" disabled={Boolean(busy)} onPress={() => void confirmDialog({ title: "Reject this place?", confirmLabel: "Reject", destructive: true }).then((ok) => { if (ok) void decide("rejected"); })} />
      </Actions>
    </Card>
  );
}

function httpsLink(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
