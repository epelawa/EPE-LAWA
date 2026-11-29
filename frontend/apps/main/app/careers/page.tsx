import type { Metadata } from "next";
import { createClient } from "../../lib/supabase";
import { PageFrame, PageIntro, SectionHeading, Notice, EmptyPanel, Panel } from "../../components/design-system";
import { pageMetadata } from "../../lib/metadata";
import { currentSubmitterHint } from "../../lib/public-submitter";
import ApplicationForm from "./application-form";
import styles from "./careers.module.css";

type Job = {
  id: string;
  slug: string;
  title: string;
  department: string | null;
  location: string;
  employment_type: string;
  description: string;
  requirements: string | null;
  apply_by: string | null;
  published_at: string | null;
};

export const metadata: Metadata = pageMetadata({
  title: "Careers",
  description: "Open roles at EPE LAWA. Apply directly — every application is read by our team.",
  path: "/careers",
});

export default async function CareersPage() {
  const who = await currentSubmitterHint();
  let jobs: Job[] = [];
  let failed = false;
  try {
    const supabase = await createClient();
    const result = await supabase
      .from("open_job_postings")
      .select("id,slug,title,department,location,employment_type,description,requirements,apply_by,published_at")
      .order("published_at", { ascending: false })
      .limit(50);
    if (result.error) {
      failed = true;
      console.error("careers public read failed", { code: result.error.code });
    } else {
      jobs = (result.data ?? []) as Job[];
    }
  } catch {
    failed = true;
  }

  return (
    <PageFrame className="ui-stack">
      <PageIntro
        title="Careers at EPE LAWA"
        description="Work that keeps Epe Division informed. Open roles are listed below — apply directly, no account needed."
        meta={<span>Applications go to the hiring desk · Replies come by email</span>}
      />
      {failed ? (
        <Notice tone="danger" role="alert">Job listings could not be loaded. Please try again shortly.</Notice>
      ) : jobs.length === 0 ? (
        <EmptyPanel
          title="No open roles right now"
          description="New roles are posted here as soon as they open. Check back soon, or follow EPE LAWA for announcements."
        />
      ) : (
        <section className="ui-stack" aria-labelledby="openings-heading">
          <SectionHeading
            title="Open roles"
            description="Every listing is published by our team and stays open until filled or closed."
            id="openings-heading"
          />
          <ul className={styles.list}>
            {jobs.map((job) => (
              <li key={job.id}>
                <Panel className="ui-stack-sm">
                  <header className={styles.head}>
                    <div>
                      <h3 className="ui-item-title">{job.title}</h3>
                      <p className="ui-meta">
                        {job.employment_type}
                        {job.department ? ` · ${job.department}` : ""} · {job.location}
                        {job.apply_by ? ` · Apply by ${new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(job.apply_by))}` : ""}
                      </p>
                    </div>
                  </header>
                  <div className="ui-prose whitespace-pre-wrap">{job.description}</div>
                  {job.requirements ? (
                    <details className={styles.requirements}>
                      <summary>Requirements</summary>
                      <div className="ui-prose whitespace-pre-wrap">{job.requirements}</div>
                    </details>
                  ) : null}
                  <details className={styles.apply}>
                    <summary>Apply for this role</summary>
                    <ApplicationForm jobId={job.id} jobTitle={job.title} signedIn={who.signedIn} accountEmail={who.email} />
                  </details>
                </Panel>
              </li>
            ))}
          </ul>
        </section>
      )}
    </PageFrame>
  );
}
