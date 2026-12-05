import { SubmitButton } from "@epelawa/ui";
import { createStaffClient } from "../../../lib/supabase";
import { EmptyPanel, Notice, PageFrame, PageIntro, Panel, SectionHeading, StatusBadge } from "@epelawa/ui";
import { saveJob, setJobStatus, decideApplication } from "./actions";

export const dynamic = "force-dynamic";

type Params = { error?: string; updated?: string };
type JobRow = {
  id: string;
  slug: string;
  title: string;
  department: string | null;
  location: string;
  employment_type: string;
  description: string;
  requirements: string | null;
  apply_by: string | null;
  status: string;
  revision: number;
};
type ApplicationRow = {
  id: string;
  job_id: string;
  full_name: string;
  email: string;
  phone: string | null;
  note: string | null;
  status: string;
  created_at: string;
};

const ERROR_TEXT: Record<string, string> = {
  invalid: "The entry was incomplete or too long. Fill the required fields and try again.",
  "save-failed": "The job could not be saved. Reload and retry.",
  "status-failed": "The status could not be changed. Reload and retry.",
  conflict: "This job was edited by someone else while you worked. Reload and apply your change again.",
  "deadline-past": "The apply-by date is already in the past. Choose today or a later date.",
  "decision-failed": "The decision could not be recorded. Reload and retry.",
  "decision-note-required": "Accepting or rejecting an application requires a short note (at least 5 characters).",
};

const input = "input";
const label = "label ui-field";

export default async function CareersPage({ searchParams }: { searchParams: Promise<Params> }) {
  const p = await searchParams;
  const db = await createStaffClient();
  // has_capability covers the owner, single grants and roles; the grants table alone missed everyone given access by a role.
  const { data: allowed, error: grantError } = await db.rpc("has_capability", { p_capability: "careers.manage" });
  if (grantError) return <PageFrame className="ui-stack"><PageIntro title="Careers" description="Job postings and applications." /><Notice tone="danger" role="alert">The careers workspace is unavailable right now. Reload the page to try again.</Notice></PageFrame>;
  if (allowed !== true) return <PageFrame className="ui-stack"><PageIntro title="Careers" description="Job postings and applications." /><Notice tone="danger" role="alert">The careers.manage capability is required. No records are shown.</Notice></PageFrame>;

  const [{ data: jobs, error }, { data: applications, error: appError }] = await Promise.all([
    db.from("job_postings").select("id,slug,title,department,location,employment_type,description,requirements,apply_by,status,revision").order("updated_at", { ascending: false }).limit(100),
    db.from("job_applications").select("id,job_id,full_name,email,phone,note,status,created_at").order("created_at", { ascending: false }).limit(200),
  ]);

  return (
    <PageFrame className="ui-stack">
      <PageIntro
        title="Careers"
        description="Post roles for hire and review applications. Open jobs appear on the public Careers page; every application is stored privately for the hiring desk."
      />
      {p.error ? <Notice tone="danger" role="alert">{ERROR_TEXT[p.error] ?? `Action could not be completed (${p.error}). Reload and retry.`}</Notice> : null}
      {p.updated ? <Notice tone="success" role="status">Careers workspace updated.</Notice> : null}

      <SectionHeading title="Open applications" id="applications" />
      {appError ? <Notice tone="danger" role="alert">Applications could not be loaded.</Notice>
        : !applications?.length ? <EmptyPanel title="No applications yet" description="Applications arrive as soon as visitors apply for an open role." />
        : <ul className="ui-list ui-stack-sm">{(applications as ApplicationRow[]).map((application) => {
          const job = (jobs ?? []).find((j) => j.id === application.job_id);
          return (
            <li key={application.id}>
              <Panel className="ui-stack-sm">
                <div className="ui-meta">
                  <StatusBadge tone={application.status === "accepted" ? "success" : application.status === "rejected" ? "danger" : "neutral"}>{application.status}</StatusBadge>
                  <span>{job ? job.title : "Job removed"}</span>
                  <span>Received {new Date(application.created_at).toLocaleString("en-NG", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Africa/Lagos" })}</span>
                </div>
                <h3 className="ui-item-title">{application.full_name}</h3>
                <p className="ui-meta">{application.email}{application.phone ? ` · ${application.phone}` : ""}</p>
                {application.note ? <p className="ui-prose" style={{ whiteSpace: "pre-wrap" }}>{application.note}</p> : null}
                <form action={decideApplication} className="ui-stack-sm">
                  <input type="hidden" name="application_id" value={application.id} />
                  <label className={label}>Decision note (required to accept or reject)<input className={input} name="note" maxLength={500} /></label>
                  <div className="ui-actions">
                    <SubmitButton pendingLabel="Saving…" className="btn-primary" useLegacyClasses name="status" value="shortlisted">Shortlist</SubmitButton>
                    <SubmitButton pendingLabel="Saving…" className="btn-secondary" useLegacyClasses name="status" value="reviewing">Mark reviewing</SubmitButton>
                    <SubmitButton pendingLabel="Saving…" className="btn-primary" useLegacyClasses name="status" value="accepted">Accept</SubmitButton>
                    <SubmitButton pendingLabel="Saving…" className="btn-secondary" useLegacyClasses name="status" value="rejected">Reject</SubmitButton>
                  </div>
                </form>
              </Panel>
            </li>
          );
        })}</ul>}

      <SectionHeading title="Post a job" id="post-job" />
      <Panel className="ui-stack-sm">
        <form action={saveJob} className="ui-stack-sm">
          <div className="ui-form-grid">
            <label className={label}>Job title<input className={input} name="title" required maxLength={200} /></label>
            <label className={label}>Department<input className={input} name="department" maxLength={120} /></label>
            <label className={label}>Location<input className={input} name="location" maxLength={120} defaultValue="Epe, Lagos State" /></label>
            <label className={label}>Type
              <select className={input} name="employment_type" defaultValue="full-time">
                <option value="full-time">Full-time</option>
                <option value="part-time">Part-time</option>
                <option value="contract">Contract</option>
                <option value="internship">Internship</option>
                <option value="volunteer">Volunteer</option>
              </select>
            </label>
            <label className={label}>Apply by (optional)<input className={input} name="apply_by" type="date" /></label>
            <label className={label}>Status
              <select className={input} name="status" defaultValue="draft"><option value="draft">Draft</option><option value="open">Open</option></select>
            </label>
          </div>
          <label className={label}>Description<textarea className={input} name="description" rows={6} required maxLength={8000} /></label>
          <label className={label}>Requirements (optional)<textarea className={input} name="requirements" rows={4} maxLength={4000} /></label>
          <div className="ui-actions"><SubmitButton pendingLabel="Publishing…" className="btn-primary" useLegacyClasses>Post job</SubmitButton></div>
        </form>
      </Panel>

      <SectionHeading title="All postings" id="postings" />
      {error ? <Notice tone="danger" role="alert">Postings could not be loaded. Reload to retry.</Notice>
        : !jobs?.length ? <EmptyPanel title="No postings yet" description="Post the first role with the form above." />
        : <ul className="ui-list ui-stack-sm">{(jobs as JobRow[]).map((job) => <JobRow key={job.id} job={job} />)}</ul>}
    </PageFrame>
  );
}

function JobRow({ job }: { job: JobRow }) {
  return (
    <li>
      <Panel className="ui-stack-sm">
        <div className="ui-meta">
          <StatusBadge tone={job.status === "open" ? "success" : job.status === "closed" ? "danger" : "neutral"}>{job.status}</StatusBadge>
          <span>Revision {job.revision}</span>
          {job.apply_by ? <span>Apply by {job.apply_by}</span> : null}
        </div>
        <h3 className="ui-item-title">{job.title}</h3>
        <p className="ui-meta">{job.employment_type}{job.department ? ` · ${job.department}` : ""} · {job.location}</p>
        <details className="ui-panel">
          <summary className="cursor-pointer font-semibold">Edit posting</summary>
          <form action={saveJob} className="ui-stack-sm">
            <input type="hidden" name="id" value={job.id} />
            <input type="hidden" name="revision" value={job.revision} />
            <div className="ui-form-grid">
              <label className={label}>Job title<input className={input} name="title" required maxLength={200} defaultValue={job.title} /></label>
              <label className={label}>Department<input className={input} name="department" maxLength={120} defaultValue={job.department ?? ""} /></label>
              <label className={label}>Location<input className={input} name="location" maxLength={120} defaultValue={job.location} /></label>
              <label className={label}>Type
                <select className={input} name="employment_type" defaultValue={job.employment_type}>
                  <option value="full-time">Full-time</option>
                  <option value="part-time">Part-time</option>
                  <option value="contract">Contract</option>
                  <option value="internship">Internship</option>
                  <option value="volunteer">Volunteer</option>
                </select>
              </label>
              <label className={label}>Apply by<input className={input} name="apply_by" type="date" defaultValue={job.apply_by ?? ""} /></label>
              <label className={label}>Status
                <select className={input} name="status" defaultValue={job.status}><option value="draft">Draft</option><option value="open">Open</option><option value="closed">Closed</option></select>
              </label>
            </div>
            <label className={label}>Description<textarea className={input} name="description" rows={6} required maxLength={8000} defaultValue={job.description} /></label>
            <label className={label}>Requirements<textarea className={input} name="requirements" rows={4} maxLength={4000} defaultValue={job.requirements ?? ""} /></label>
            <div className="ui-actions"><SubmitButton pendingLabel="Saving…" className="btn-primary" useLegacyClasses>Save changes</SubmitButton></div>
          </form>
        </details>
        <form action={setJobStatus} className="ui-actions">
          <input type="hidden" name="id" value={job.id} />
          <input type="hidden" name="revision" value={job.revision} />
          <input type="hidden" name="title" value={job.title} />
          <input type="hidden" name="department" value={job.department ?? ""} />
          <input type="hidden" name="location" value={job.location} />
          <input type="hidden" name="employment_type" value={job.employment_type} />
          <input type="hidden" name="description" value={job.description} />
          <input type="hidden" name="requirements" value={job.requirements ?? ""} />
          <input type="hidden" name="apply_by" value={job.apply_by ?? ""} />
          {job.status !== "open" ? <SubmitButton pendingLabel="Opening…" className="btn-primary" useLegacyClasses name="status" value="open">Open for applications</SubmitButton> : null}
          {job.status !== "closed" ? <SubmitButton pendingLabel="Closing…" className="btn-secondary" useLegacyClasses name="status" value="closed">Close</SubmitButton> : null}
        </form>
      </Panel>
    </li>
  );
}
