import { OperationsPanel, IncidentForm, type Incident } from "../../../components/operations-panel";
import { Notice, PageFrame, PageIntro, Panel, SubmitButton } from "@epelawa/ui";
import { createStaffClient } from "../../../lib/supabase";
import { clearProblems } from "./actions";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const metadata = { title: "App problems · EPE LAWA Admin" };

type Problem = {
  id: number; platform: "android" | "ios" | "web"; app_version: string; place: string; message: string;
  stack: string | null; screen: string | null; occurrences: number; first_seen: string; last_seen: string;
};

const PLATFORM: Record<Problem["platform"], string> = { android: "Android app", ios: "iPhone app", web: "Website" };
const CLEARED: Record<string, { tone: "success" | "danger"; text: string }> = {
  one: { tone: "success", text: "Cleared." },
  all: { tone: "success", text: "The list is clear." },
  failed: { tone: "danger", text: "That did not work. Try again in a minute." },
};

function when(iso: string): string {
  return new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" }).format(new Date(iso));
}

export default async function AppProblemsPage({ searchParams }: { searchParams?: Promise<{ cleared?: string }> }) {
  const cleared = CLEARED[(await searchParams)?.cleared ?? ""];
  const db = await createStaffClient();
  const { data, error } = await db.rpc("app_error_list", { p_days: 14, p_limit: 200 });
  const problems = (Array.isArray(data) ? data : []) as Problem[];
  const diagnostics = await db.rpc("operations_snapshot");
  const snapshot = !diagnostics.error && diagnostics.data && typeof diagnostics.data === "object" ? diagnostics.data as Record<string, unknown> : null;
  const incidents = (Array.isArray(snapshot?.incidents) ? snapshot.incidents : []) as Incident[];
  const total = problems.reduce((sum, p) => sum + p.occurrences, 0);
  return (
    <PageFrame className="ui-stack">
      <PageIntro
        title="Operations & app problems"
        description="Errors people ran into in the app and on the website over the last 14 days. Each one is sent automatically, without names or emails. The same problem is counted, not repeated."
      />
      <OperationsPanel snapshot={snapshot} />
      {cleared ? <Notice tone={cleared.tone} role="status">{cleared.text}</Notice> : null}
      {error ? (
        <Panel role="alert"><p>{/forbidden/.test(error.message) ? "Your role cannot see this page." : "The list could not be loaded just now. Refresh in a minute."}</p></Panel>
      ) : problems.length === 0 ? (
        <Panel><h2>No problems reported</h2><p>No reports are available in this window. This does not prove every device/provider is reporting or error-free.</p></Panel>
      ) : (
        <>
          <Panel>
            <p><strong>{problems.length}</strong> different problems, seen <strong>{total}</strong> times in total.</p>
            <form action={clearProblems}>
              <SubmitButton pendingLabel="Clearing…" className="btn-secondary" useLegacyClasses>Clear the whole list</SubmitButton>
            </form>
          </Panel>
          {problems.map((problem) => (
            <Panel key={problem.id}>
              <h2 style={{ fontSize: "1rem", wordBreak: "break-word" }}>{problem.message}</h2>
              <p>
                {PLATFORM[problem.platform]} · version {problem.app_version} · seen {problem.occurrences} {problem.occurrences === 1 ? "time" : "times"}
                <br />
                Last: {when(problem.last_seen)}{problem.screen ? ` · on ${problem.screen}` : ""}
              </p>
              {problem.stack ? (
                <details>
                  <summary>Details for a developer</summary>
                  <pre style={{ whiteSpace: "pre-wrap", fontSize: ".8rem", maxHeight: 260, overflow: "auto" }}>{problem.stack}</pre>
                </details>
              ) : null}
              <IncidentForm id={problem.id} lastSeen={problem.last_seen} incident={incidents.find((i) => i.report_id === problem.id)} />
              <form action={clearProblems}>
                <input type="hidden" name="id" value={problem.id} />
                <SubmitButton pendingLabel="Clearing…" className="btn-secondary" useLegacyClasses>Mark as dealt with</SubmitButton>
              </form>
            </Panel>
          ))}
        </>
      )}
    </PageFrame>
  );
}
