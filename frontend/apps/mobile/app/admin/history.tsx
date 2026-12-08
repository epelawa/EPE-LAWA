/**
 * Admin mode → Ìtàn Ìlú Mi. Review history contributions (publish with the
 * public text and citation, ask for changes, or reject) and close correction
 * requests about published records. Same rules as the website review page.
 */
import { useState } from "react";
import { View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "../../src/lib/supabase";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { confirmDialog } from "../../src/components/ui/dialog";
import { staffRows } from "../../src/features/admin/api";
import { Actions, AdminGate, AdminScreen, Card, DraftRestored, Empty, Failed, Loading, Meta, Pill, ReasonAction, Section, Segmented, adminStyles, when } from "../../src/features/admin/ui";
import { useFormDraft } from "../../src/lib/form-drafts";
import { Field, useWebAction, YesNo } from "../../src/features/admin/form";

type Contribution = { id: string; title: string; account: string; source_description: string | null; source_url: string | null; submitted_at: string; community: string | null; category: string | null; family_name: string | null; lineage_description: string | null; rights_description: string | null; submitter_name: string | null; image_key: string | null };
type Request = { id: string; record_ref: string; request_kind: string; message: string; sender_name: string | null; created_at: string };
const KEY = ["admin", "history"] as const;

export default function AdminHistory() {
  return (
    <AdminGate capability="history.review">
      <History />
    </AdminGate>
  );
}

function History() {
  const [tab, setTab] = useState<"queue" | "corrections">("queue");
  const queue = useQuery({
    queryKey: [...KEY, "queue"],
    queryFn: () => staffRows<Contribution>(supabase().from("history_contributions").select("id,title,account,source_description,source_url,submitted_at,community,category,family_name,lineage_description,rights_description,submitter_name,image_key").eq("status", "pending").order("submitted_at", { ascending: true }).limit(100) as never),
  });
  const requests = useQuery({
    queryKey: [...KEY, "requests"],
    queryFn: () => staffRows<Request>(supabase().from("history_correction_requests").select("id,record_ref,request_kind,message,sender_name,created_at").eq("status", "open").order("created_at", { ascending: true }).limit(100) as never),
  });
  const { run, busy } = useWebAction([KEY]);

  return (
    <AdminScreen title="Ìtàn Ìlú Mi" subtitle="Family and town history sent by readers" onRefresh={() => Promise.all([queue.refetch(), requests.refetch()])}>
      <Segmented swipe value={tab} onChange={setTab} options={[{ value: "queue", label: "Contributions", count: queue.data?.length }, { value: "corrections", label: "Corrections", count: requests.data?.length }]} />
      {tab === "queue" ? (
        queue.isLoading ? <Loading /> : queue.error ? <Failed error={queue.error} onRetry={() => void queue.refetch()} /> : (
          <Section title="Waiting for review" count={queue.data?.length ?? 0} note="Publishing shows your edited public text, never the raw submission.">
            {!queue.data?.length ? <Empty title="Nothing waiting" /> : null}
            {queue.data?.map((row) => <ContributionCard key={row.id} row={row} busy={busy} run={run} />)}
          </Section>
        )
      ) : (
        requests.isLoading ? <Loading /> : requests.error ? <Failed error={requests.error} onRetry={() => void requests.refetch()} /> : (
          <Section title="Correction and removal requests" count={requests.data?.length ?? 0}>
            {!requests.data?.length ? <Empty title="No open requests" /> : null}
            {requests.data?.map((row) => (
              <Card key={row.id}>
                <View style={adminStyles.wrap}><Pill label={row.request_kind === "removal" ? "Removal" : "Correction"} tone={row.request_kind === "removal" ? "danger" : "info"} /><Pill label={row.record_ref} /></View>
                <View style={adminStyles.quote}><AppText variant="body">{row.message}</AppText></View>
                <Meta>{row.sender_name ? `From ${row.sender_name} · ` : ""}{when(row.created_at)}</Meta>
                <Actions>
                  <ReasonAction label="Resolved" variant="primary" minLength={0} placeholder="What you changed (optional)" onSubmit={async (note) => { await run("history.correction", { requestId: row.id, status: "resolved", staffNote: note }, { rethrow: true, success: "Marked resolved" }); }} />
                  <ReasonAction label="Dismiss" minLength={0} placeholder="Why (optional)" onSubmit={async (note) => { await run("history.correction", { requestId: row.id, status: "dismissed", staffNote: note }, { rethrow: true, success: "Request dismissed" }); }} />
                </Actions>
              </Card>
            ))}
          </Section>
        )
      )}
    </AdminScreen>
  );
}

function ContributionCard({ row, busy, run }: { row: Contribution; busy: string | null; run: ReturnType<typeof useWebAction>["run"] }) {
  const [open, setOpen] = useState(false);
  const [account, setAccount] = useState(row.account);
  const [familyName, setFamilyName] = useState(row.family_name ?? "");
  const [lineage, setLineage] = useState(row.lineage_description ?? "");
  const [citation, setCitation] = useState(row.source_description ?? "");
  const [sourceUrl, setSourceUrl] = useState(row.source_url ?? "");
  const [publishImage, setPublishImage] = useState(false);
  // Edits survive leaving the app; the card reopens with them.
  const draft = useFormDraft(`admin-contribution:${row.id}`, { account, familyName, lineage, citation, sourceUrl }, (saved) => {
    setAccount(saved.account ?? row.account); setFamilyName(saved.familyName ?? ""); setLineage(saved.lineage ?? ""); setCitation(saved.citation ?? ""); setSourceUrl(saved.sourceUrl ?? ""); setOpen(true);
  });
  const urlBad = Boolean(sourceUrl.trim()) && !/^https:\/\//i.test(sourceUrl.trim());
  const publishProblem = account.trim().length < 20 ? "The public text needs at least 20 characters." : citation.trim().length < 3 ? "Add a citation (3+ characters)." : urlBad ? "The source link must start with https://" : null;
  const decide = (decision: "published" | "needs_revision" | "rejected") => run("history.decide", {
    contributionId: row.id, decision, publicAccount: account.trim(), publicFamilyName: familyName.trim(), publicLineageDescription: lineage.trim(),
    publicCitation: citation.trim(), publicSourceUrl: sourceUrl.trim(), publishImage: publishImage ? "yes" : "",
  }, { tag: row.id, success: decision === "published" ? "Published to Ìtàn Ìlú Mi" : decision === "rejected" ? "Contribution rejected" : "Sent back for changes" }).then((result) => { if (result) draft.clear(); return result; });
  return (
    <Card>
      <View style={adminStyles.wrap}>{row.category ? <Pill label={row.category} /> : null}{row.community ? <Pill label={row.community} tone="info" /> : null}</View>
      <AppText variant="subtitle">{row.title}</AppText>
      {draft.restored ? <DraftRestored onDiscard={draft.discard} /> : null}
      {!open ? <AppText variant="small" tone="muted" numberOfLines={8}>{row.account}</AppText> : null}
      {row.rights_description ? <Meta>Rights: {row.rights_description}</Meta> : null}
      <Meta>{row.submitter_name ? `From ${row.submitter_name} · ` : ""}{when(row.submitted_at)}</Meta>
      {open ? (
        <>
          <Field label="Public text" hint="What readers will see. Edit for accuracy and fairness." value={account} onChangeText={setAccount} multiline maxLength={20000} style={{ minHeight: 160 }} />
          <Field label="Family name (optional)" value={familyName} onChangeText={setFamilyName} maxLength={180} />
          <Field label="Lineage (optional)" value={lineage} onChangeText={setLineage} multiline maxLength={5000} />
          <Field label="Citation" hint="Who told it, or where it is written down." value={citation} onChangeText={setCitation} multiline maxLength={1000} />
          <Field label="Source link (https, optional)" value={sourceUrl} onChangeText={setSourceUrl} autoCapitalize="none" keyboardType="url" maxLength={1000} error={urlBad ? "Must start with https://" : null} />
          {row.image_key ? <YesNo label="Publish the photo too" note="Only if the sender has the right to share it." value={publishImage} onChange={setPublishImage} /> : null}
          {publishProblem ? <Meta>{publishProblem}</Meta> : null}
        </>
      ) : null}
      <Actions>
        {open ? <Button label="Publish" size="sm" icon="checkmark-circle-outline" loading={busy === row.id} disabled={Boolean(busy) || Boolean(publishProblem)} onPress={() => void decide("published")} /> : <Button label="Review & publish" size="sm" icon="create-outline" onPress={() => setOpen(true)} />}
        <Button label="Ask for changes" size="sm" variant="secondary" disabled={Boolean(busy)} onPress={() => void decide("needs_revision")} />
        <Button label="Reject" size="sm" variant="ghost" disabled={Boolean(busy)} onPress={() => void confirmDialog({ title: "Reject this contribution?", confirmLabel: "Reject", destructive: true }).then((ok) => { if (ok) void decide("rejected"); })} />
      </Actions>
    </Card>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
