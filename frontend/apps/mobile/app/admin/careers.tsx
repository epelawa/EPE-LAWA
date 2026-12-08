/**
 * Admin mode → Careers. Job posts (add, edit, open, close) and the applications
 * that come in for them (review, shortlist, accept, reject).
 */
import { useState } from "react";
import { Linking, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "../../src/lib/supabase";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { staffRows } from "../../src/features/admin/api";
import { Actions, AdminGate, AdminScreen, Card, DraftRestored, Empty, Failed, Loading, Meta, Pill, Section, Segmented, adminStyles, when } from "../../src/features/admin/ui";
import { useFormDraft } from "../../src/lib/form-drafts";
import { Choice, Field, useWebAction } from "../../src/features/admin/form";

type Job = { id: string; slug: string; title: string; department: string | null; location: string | null; employment_type: string; description: string; requirements: string | null; apply_by: string | null; status: string; revision: number };
type Application = { id: string; job_id: string; full_name: string; email: string; phone: string | null; note: string | null; status: string; created_at: string };
const KEY = ["admin", "careers"] as const;
const TYPES = [{ value: "full-time", label: "Full-time" }, { value: "part-time", label: "Part-time" }, { value: "contract", label: "Contract" }, { value: "internship", label: "Internship" }, { value: "volunteer", label: "Volunteer" }] as const;
const APP_STATUS = [{ value: "reviewing", label: "Reviewing" }, { value: "shortlisted", label: "Shortlist" }, { value: "accepted", label: "Accept" }, { value: "rejected", label: "Reject" }] as const;

export default function AdminCareers() {
  return (
    <AdminGate capability="careers.manage">
      <Careers />
    </AdminGate>
  );
}

function Careers() {
  const [tab, setTab] = useState<"jobs" | "applications">("jobs");
  const [editing, setEditing] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<{ id: string; status: "accepted" | "rejected" } | null>(null);
  const [reason, setReason] = useState("");
  const data = useQuery({
    queryKey: KEY,
    queryFn: async () => {
      const [jobs, applications] = await Promise.all([
        staffRows<Job>(supabase().from("job_postings").select("id,slug,title,department,location,employment_type,description,requirements,apply_by,status,revision").order("created_at", { ascending: false }).limit(200) as never),
        staffRows<Application>(supabase().from("job_applications").select("id,job_id,full_name,email,phone,note,status,created_at").order("created_at", { ascending: false }).limit(300) as never),
      ]);
      return { jobs, applications };
    },
  });
  const { run, busy } = useWebAction([KEY]);
  const jobs = data.data?.jobs ?? [];
  const waiting = (data.data?.applications ?? []).filter((a) => a.status === "received" || a.status === "reviewing").length;
  return (
    <AdminScreen title="Careers" subtitle="Jobs and applications" onRefresh={() => data.refetch()}>
      <Segmented swipe value={tab} onChange={setTab} options={[{ value: "jobs", label: "Jobs", count: jobs.length }, { value: "applications", label: "Applications", count: waiting }]} />
      {data.isLoading ? <Loading /> : data.error ? <Failed error={data.error} onRetry={() => void data.refetch()} /> : tab === "jobs" ? (
        <Section title="Job posts" action={<Button label="Add" size="sm" icon="add" onPress={() => setEditing("new")} />}>
          {editing === "new" ? <JobForm onClose={() => setEditing(null)} /> : null}
          {!jobs.length && editing !== "new" ? <Empty icon="briefcase-outline" title="No jobs yet" /> : null}
          {jobs.map((job) => editing === job.id ? <JobForm key={job.id} job={job} onClose={() => setEditing(null)} /> : (
            <Card key={job.id}>
              <View style={adminStyles.wrap}><Pill label={job.status === "open" ? "Open" : job.status === "closed" ? "Closed" : "Draft"} tone={job.status === "open" ? "success" : "neutral"} /><Pill label={job.employment_type} /></View>
              <AppText variant="subtitle">{job.title}</AppText>
              <Meta>{[job.department, job.location, job.apply_by ? `Apply by ${job.apply_by}` : null].filter(Boolean).join(" · ")}</Meta>
              <Actions>
                <Button label="Edit" size="sm" variant="secondary" icon="create-outline" onPress={() => setEditing(job.id)} />
                {job.status !== "open" ? <Button label="Open" size="sm" loading={busy === job.id} disabled={Boolean(busy)} onPress={() => void run("careers.status", { ...jobFields(job), status: "open" }, { tag: job.id, success: "Job is open" })} /> : <Button label="Close" size="sm" variant="ghost" loading={busy === job.id} disabled={Boolean(busy)} onPress={() => void run("careers.status", { ...jobFields(job), status: "closed" }, { tag: job.id, success: "Job closed" })} />}
              </Actions>
            </Card>
          ))}
        </Section>
      ) : (
        <Section title="Applications" count={data.data?.applications.length ?? 0}>
          {!data.data?.applications.length ? <Empty title="No applications yet" /> : null}
          {data.data?.applications.map((a) => (
            <Card key={a.id}>
              <View style={adminStyles.wrap}><Pill label={a.status} tone={a.status === "accepted" ? "success" : a.status === "rejected" ? "danger" : a.status === "shortlisted" ? "info" : "warning"} /><Pill label={jobs.find((j) => j.id === a.job_id)?.title ?? "Job"} /></View>
              <AppText variant="subtitle">{a.full_name}</AppText>
              <View style={adminStyles.wrap}>
                <AppText variant="small" tone="accent" onPress={() => void Linking.openURL(`mailto:${a.email}`)}>{a.email}</AppText>
                {a.phone ? <AppText variant="small" tone="accent" onPress={() => void Linking.openURL(`tel:${a.phone}`)}>{a.phone}</AppText> : null}
              </View>
              {a.note ? <AppText variant="small" tone="muted">{a.note}</AppText> : null}
              <Meta>{when(a.created_at)}</Meta>
              {deciding?.id === a.id ? (
                <View>
                  <Field
                    label={deciding.status === "accepted" ? "Why accept? (sent with the decision, 5+ characters)" : "Why reject? (sent with the decision, 5+ characters)"}
                    value={reason}
                    onChangeText={setReason}
                    multiline
                    maxLength={1000}
                  />
                  <Actions>
                    <Button
                      label={deciding.status === "accepted" ? "Accept" : "Reject"}
                      size="sm"
                      variant={deciding.status === "rejected" ? "danger" : "primary"}
                      loading={busy === `${a.id}${deciding.status}`}
                      disabled={Boolean(busy) || reason.trim().length < 5}
                      onPress={() => void run("careers.application", { application_id: a.id, status: deciding.status, note: reason.trim() }, { tag: `${a.id}${deciding.status}` }).then((r) => { if (r) { setDeciding(null); setReason(""); } })}
                    />
                    <Button label="Cancel" size="sm" variant="ghost" onPress={() => { setDeciding(null); setReason(""); }} />
                  </Actions>
                </View>
              ) : (
                <Actions>
                  {APP_STATUS.filter((s) => s.value !== a.status).map((s) => (
                    <Button
                      key={s.value}
                      label={s.label}
                      size="sm"
                      variant={s.value === "rejected" ? "ghost" : "secondary"}
                      loading={busy === `${a.id}${s.value}`}
                      disabled={Boolean(busy)}
                      onPress={() => {
                        // Accepting or rejecting needs a reason (the database requires 5+ characters).
                        if (s.value === "accepted" || s.value === "rejected") { setDeciding({ id: a.id, status: s.value }); setReason(""); return; }
                        void run("careers.application", { application_id: a.id, status: s.value, note: "" }, { tag: `${a.id}${s.value}` });
                      }}
                    />
                  ))}
                </Actions>
              )}
            </Card>
          ))}
        </Section>
      )}
    </AdminScreen>
  );
}

function jobFields(job: Job) {
  return { id: job.id, revision: String(job.revision), title: job.title, department: job.department ?? "", location: job.location ?? "", employment_type: job.employment_type, description: job.description, requirements: job.requirements ?? "", apply_by: job.apply_by ?? "" };
}

function JobForm({ job, onClose }: { job?: Job; onClose: () => void }) {
  const [f, setF] = useState({ title: job?.title ?? "", department: job?.department ?? "", location: job?.location ?? "Epe, Lagos", description: job?.description ?? "", requirements: job?.requirements ?? "", apply_by: job?.apply_by ?? "" });
  const [type, setType] = useState(job?.employment_type ?? "full-time");
  const [status, setStatus] = useState(job?.status ?? "draft");
  // The revision this form was opened with: a newer save by someone else then
  // fails with a conflict instead of being overwritten by these older fields.
  const [revision] = useState(job?.revision);
  const set = (key: keyof typeof f) => (value: string) => setF((s) => ({ ...s, [key]: value }));
  // Unsaved text survives leaving the app; it is back when this job form opens again.
  const draft = useFormDraft(`admin-job:${job?.id ?? "new"}`, { f, type, status }, (saved) => { setF((s) => ({ ...s, ...saved.f })); if (saved.type) setType(saved.type); if (saved.status) setStatus(saved.status); });
  const close = () => { draft.clear(); onClose(); };
  const { run, busy } = useWebAction([KEY]);
  const problem = f.title.trim().length < 3 ? "Give the job a title." : f.description.trim().length < 10 ? "Describe the job (10+ characters)." : f.apply_by && !/^\d{4}-\d{2}-\d{2}$/.test(f.apply_by) ? "Write the closing date as YYYY-MM-DD." : null;
  return (
    <Card tone="info">
      {draft.restored ? <DraftRestored onDiscard={draft.discard} /> : null}
      <Field label="Title" value={f.title} onChangeText={set("title")} maxLength={200} />
      <Field label="Department" value={f.department} onChangeText={set("department")} maxLength={120} />
      <Field label="Location" value={f.location} onChangeText={set("location")} maxLength={160} />
      <Choice label="Type" value={type} onChange={setType} options={TYPES} />
      <Field label="Description" value={f.description} onChangeText={set("description")} multiline maxLength={8000} style={{ minHeight: 120 }} />
      <Field label="Requirements" value={f.requirements} onChangeText={set("requirements")} multiline maxLength={10000} />
      <Field label="Apply by (YYYY-MM-DD, optional)" value={f.apply_by} onChangeText={set("apply_by")} keyboardType="numbers-and-punctuation" maxLength={10} />
      <Choice label="State" value={status} onChange={setStatus} options={[{ value: "draft", label: "Draft" }, { value: "open", label: "Open" }, { value: "closed", label: "Closed" }]} />
      {problem ? <Meta>{problem}</Meta> : null}
      <Actions>
        <Button label="Save" size="sm" loading={busy === "save"} disabled={Boolean(problem) || Boolean(busy)} onPress={() => void run("careers.save", { ...(job ? { id: job.id, revision: String(revision) } : {}), ...Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim()])), employment_type: type, status }, { tag: "save" }).then((r) => { if (r) close(); })} />
        <Button label="Cancel" size="sm" variant="ghost" onPress={close} />
      </Actions>
    </Card>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
