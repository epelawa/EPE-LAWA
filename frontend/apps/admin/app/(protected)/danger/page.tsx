import { Notice, PageFrame, PageIntro, Panel, SubmitButton } from "@epelawa/ui";
import { createStaffClient } from "../../../lib/supabase";
import { DANGER_PHRASES, type DangerAction } from "../../../lib/danger";
import { runDangerAction } from "./actions";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const metadata = { title: "Danger zone · EPE LAWA Admin" };

const CARDS: Array<{ action: DangerAction; title: string; body: string; button: string }> = [
  { action: "files", title: "Delete all files", body: "Removes every uploaded photo and file: article pictures, business photos, profile pictures, recordings kept as files. Database backups are left alone.", button: "Delete all files" },
  { action: "backups", title: "Delete all backups", body: "Removes every saved copy of the database. After this you cannot go back to an earlier day.", button: "Delete all backups" },
  { action: "news", title: "Delete all news", body: "Removes every news article at once, with its comments, likes, views, saved copies and the pictures uploaded for it. Categories and authors stay. Last month's news is also deleted automatically when each month ends (switch in the app: Admin → Newsroom → News clean-up).", button: "Delete all news" },
  { action: "data", title: "Delete all data, keep accounts and settings", body: "Removes all content and activity: news, Village Square, businesses, events, history, Who is Who, live shows, help requests, messages and activity logs. Every account, staff member, role and setting stays exactly as it is, and so does the audit trail of staff actions (this wipe is added to it).", button: "Delete all data" },
  { action: "metrics", title: "Reset analytics and paid orders", body: "Permanently clears visitor, story-read, business-click and presence counters, plus marketplace, listing and store orders and payments. Accounts, profiles, content, settings, uploaded files and audit history stay. There is no undo.", button: "Reset analytics and paid orders" },
];

export default async function DangerZonePage({ searchParams }: { searchParams: Promise<{ done?: string; ok?: string; note?: string }> }) {
  const { done, ok, note } = await searchParams;
  const db = await createStaffClient();
  const { data: owner, error } = await db.rpc("staff_roles_authorized");
  if (error || owner !== true) {
    return (
      <PageFrame>
        <PageIntro title="Danger zone" description="Only the owner can open this page." />
      </PageFrame>
    );
  }
  return (
    <PageFrame className="ui-stack">
      <PageIntro title="Danger zone" description="These buttons delete things for good. There is no undo. Take a backup first if you might want anything back." />
      {done && note ? <Notice tone={ok === "1" ? "success" : "danger"} role="status">{note}</Notice> : null}
      {CARDS.map((card) => (
        <Panel key={card.action}>
          <h2>{card.title}</h2>
          <p>{card.body}</p>
          <form action={runDangerAction} className="ui-stack-sm">
            <input type="hidden" name="action" value={card.action} />
            <label>
              To confirm, type <strong>{DANGER_PHRASES[card.action]}</strong>
              <input name="confirm" required autoComplete="off" spellCheck={false} pattern={DANGER_PHRASES[card.action]} />
            </label>
            <SubmitButton pendingLabel="Deleting…" className="btn-danger" useLegacyClasses>{card.button}</SubmitButton>
          </form>
        </Panel>
      ))}
    </PageFrame>
  );
}
