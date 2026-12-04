import type { Metadata } from "next";
import Link from "../../../components/admin-link";
import { EmptyPanel, Notice, PageFrame, PageIntro, Panel, SectionHeading, StatusBadge } from "@epelawa/ui";
import { createStaffClient } from "../../../lib/supabase";
import { adminHref } from "../../../lib/admin-path";
import { lagosExact } from "../../../lib/lagos-time";
import ConfirmSubmit from "../../../components/confirm-submit";
import { retryFailedEmails, sendQueuedEmails } from "./actions";
import { emailEventLabel, emailEventTone, emailPurposeLabel, nextLagosMidnight, queueKindLabel, type EmailOverview } from "../../../lib/email-tracking";

export const metadata: Metadata = { title: "Emails", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

const WINDOWS: Record<string, { label: string; hours: number }> = {
  "24h": { label: "Last 24 hours", hours: 24 },
  "7d": { label: "Last 7 days", hours: 24 * 7 },
  "30d": { label: "Last 30 days", hours: 24 * 30 },
};

const QUEUE_TONE: Record<string, "neutral" | "success" | "warning" | "danger"> = {
  queued: "warning", sending: "warning", sent: "success", failed: "danger", superseded: "neutral", cancelled: "neutral",
};

function flash(params: Record<string, string | undefined>) {
  switch (params.status) {
    case "flushed": return <Notice tone={Number(params.retry) > 0 ? "warning" : "success"} role="status">Sent {params.sent ?? 0}. {Number(params.retry) > 0 ? `${params.retry} could not be sent and stay queued for the next run.` : "Nothing left waiting."} {Number(params.skipped) > 0 ? `${params.skipped} no longer needed (account already confirmed or gone).` : ""}</Notice>;
    case "requeued": return <Notice tone="success" role="status">{params.count ?? 0} failed email(s) put back in the queue.</Notice>;
    case "denied": return <Notice tone="danger" role="alert">Only a primary administrator can send queued emails.</Notice>;
    case "unavailable": return <Notice tone="danger" role="alert">The email queue could not be reached. Try again in a minute.</Notice>;
    default: return null;
  }
}

export default async function EmailsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const params = await searchParams;
  const windowKey = params.window && params.window in WINDOWS ? params.window : "7d";
  const since = new Date(Date.now() - WINDOWS[windowKey].hours * 3600_000).toISOString();
  const db = await createStaffClient();
  const { data, error } = await db.rpc("admin_email_overview", { p_since: since });
  if (error) {
    const denied = error.message === "email_overview_forbidden";
    return <PageFrame><PageIntro title="Emails" description="Account emails: sent, delivered, bounced, failed and queued." />
      <EmptyPanel title={denied ? "Not available for your role" : "Email tracking unavailable"} description={denied ? "Email tracking needs the primary administrator or the audit.read capability." : "Apply the database migration 20261208100000, then reload."} actions={<Link href={adminHref("/")}>Back to dashboard</Link>} />
    </PageFrame>;
  }
  const overview = data as EmailOverview;
  const c = overview.counts;
  const webhookReady = Boolean(process.env.RESEND_WEBHOOK_SECRET?.trim());
  const open = overview.queue.queued;
  const stats: Array<{ label: string; value: number; hint: string }> = [
    { label: "Sent", value: c.sent, hint: "Accepted by Resend" },
    { label: "Delivered", value: c.delivered, hint: webhookReady ? "Confirmed by the receiving server" : "Needs the Resend webhook" },
    { label: "Bounced", value: c.bounced, hint: webhookReady ? "Bounced or marked as spam" : "Needs the Resend webhook" },
    { label: "Failed", value: c.failed, hint: "Resend refused or could not be reached" },
    { label: "Queued now", value: open, hint: `Sends automatically ${lagosExact(nextLagosMidnight().toISOString())}` },
  ];

  return (
    <PageFrame className="ui-stack">
      <PageIntro title="Emails" description="Every email EPE LAWA sends through Resend — account codes and links, newsletters and digests, support and enquiry replies, business, event and Ìtàn Ilú Mi notices, AI replies: how many went out, reached the inbox, bounced or failed, and what is waiting in the queue. Addresses are hashed or masked; message bodies, codes and links are never stored." />
      {flash(params)}
      <nav className="ui-tabs" aria-label="Time window">
        {Object.entries(WINDOWS).map(([key, value]) => <Link key={key} href={`${adminHref("/emails")}?window=${key}`} aria-current={key === windowKey ? "page" : undefined}>{value.label}</Link>)}
      </nav>
      <div className="ui-grid">
        {stats.map((stat) => <Panel key={stat.label}><p className="ui-muted" style={{ margin: 0 }}>{stat.label}</p><p className="ui-number" style={{ margin: "6px 0", fontSize: 30, fontWeight: 700 }}>{stat.value}</p><p className="ui-muted" style={{ margin: 0, fontSize: 13 }}>{stat.hint}</p></Panel>)}
      </div>
      {overview.by_purpose?.length ? <Panel className="ui-stack-sm">
        <SectionHeading title="By email type" description={`${WINDOWS[windowKey].label}. Newsletters, support, business and other non-account emails are counted from this update on; earlier ones were not recorded.`} />
        <div className="ui-table-wrap" style={{ overflowX: "auto" }}>
          <table className="ui-table"><thead><tr><th>Type</th><th>Sent</th><th>Delivered</th><th>Failed</th></tr></thead>
            <tbody>{overview.by_purpose.map((row) => <tr key={row.purpose}><td>{emailPurposeLabel(row.purpose)}</td><td className="ui-number">{row.sent}</td><td className="ui-number">{webhookReady ? row.delivered : "—"}</td><td className="ui-number">{row.failed}</td></tr>)}</tbody>
          </table>
        </div>
      </Panel> : null}
      {!webhookReady ? <Notice tone="warning">Delivered and bounced counts need Resend’s delivery webhook. In Resend → Webhooks add <code>https://epelawa.com/api/webhooks/resend</code> with the events email.delivered, email.bounced, email.complained and email.delivery_delayed, then save its signing secret in Vercel as <code>RESEND_WEBHOOK_SECRET</code> and redeploy.</Notice> : null}

      <Panel className="ui-stack-sm">
        <SectionHeading title="Queue" description={`Emails that could not be sent when requested (provider limit, outage or configuration). They go out automatically after midnight, at ${lagosExact(nextLagosMidnight().toISOString())}, with a fresh code or link. ${overview.queue.failed ? `${overview.queue.failed} gave up after 5 attempts.` : ""}`} />
        {overview.can_send ? <div className="ui-actions">
          {open > 0 ? <form action={sendQueuedEmails}><ConfirmSubmit className="ep-button ep-button--primary" message={`Send all ${open} queued email(s) now? Each gets a fresh code or link.`} confirmLabel="Send all">Send all ({open})</ConfirmSubmit></form> : <button type="button" className="ep-button ep-button--primary" disabled>Send all (0)</button>}
          {overview.queue.failed ? <form action={retryFailedEmails}><ConfirmSubmit className="ep-button ep-button--secondary" message="Put failed emails from the last 7 days back in the queue?" confirmLabel="Retry">Retry failed ({overview.queue.failed})</ConfirmSubmit></form> : null}
        </div> : <p className="ui-muted" style={{ margin: 0 }}>Only a primary administrator can send the queue by hand.</p>}
        {overview.queue_rows.length === 0 ? <p className="ui-muted" style={{ margin: 0 }}>Nothing has been queued in the last 30 days.</p> : <div className="ui-table-wrap" style={{ overflowX: "auto" }}>
          <table className="ui-table"><thead><tr><th>Email</th><th>Recipient</th><th>Status</th><th>Attempts</th><th>Queued</th><th>Sent</th><th>Last error</th></tr></thead>
            <tbody>{overview.queue_rows.map((row) => <tr key={row.id}><td>{queueKindLabel(row.kind)}</td><td>{row.recipient}</td><td><StatusBadge tone={QUEUE_TONE[row.status] ?? "neutral"}>{row.status}</StatusBadge></td><td className="ui-number">{row.attempts}</td><td className="ui-number">{lagosExact(row.queued_at)}</td><td className="ui-number">{lagosExact(row.sent_at)}</td><td>{row.last_error ?? "—"}</td></tr>)}</tbody>
          </table></div>}
      </Panel>

      <Panel className="ui-stack-sm">
        <SectionHeading title="Activity" description={`${WINDOWS[windowKey].label}: ${c.issued} codes/links issued, ${c.confirmed} used. Most recent first.`} />
        {overview.events.length === 0 ? <p className="ui-muted" style={{ margin: 0 }}>No email activity in this window.</p> : <ul className="ui-list ui-stack-sm" style={{ gap: 10 }}>
          {overview.events.map((event) => <li key={event.id} className="ui-row" style={{ justifyContent: "space-between" }}>
            <span className="ui-row" style={{ gap: 10 }}><StatusBadge tone={emailEventTone(event.event)}>{emailEventLabel(event.event)}</StatusBadge><span className="ui-muted">{emailPurposeLabel(event.purpose)}{event.who ? ` · #${event.who}` : ""}</span></span>
            <span className="ui-number ui-muted">{lagosExact(event.created_at)}</span>
          </li>)}
        </ul>}
      </Panel>
    </PageFrame>
  );
}
