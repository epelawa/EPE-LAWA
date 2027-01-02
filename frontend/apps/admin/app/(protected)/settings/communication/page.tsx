import type { Metadata } from "next";
import Link from "../../../../components/admin-link";
import { EmptyPanel, PageFrame, PageIntro, Panel, SectionHeading } from "@epelawa/ui";
import { createStaffClient } from "../../../../lib/supabase";
import { adminHref } from "../../../../lib/admin-path";
import BusySubmit from "../../../../components/busy-submit";
import { saveCommunicationSettings } from "./actions";

export const metadata: Metadata = { title: "Communication preferences · EPE LAWA Admin", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

type Settings = {
  birthday_enabled: boolean;
  checkin_enabled: boolean;
  daily_limit: number;
  birthday_messages: string[];
  checkin_messages: string[];
};

const defaults: Settings = {
  birthday_enabled: false,
  checkin_enabled: false,
  daily_limit: 50,
  birthday_messages: ["Happy birthday from EPE LAWA. We hope your day is peaceful and meaningful."],
  checkin_messages: ["A gentle check-in from EPE LAWA. We are here if you need community news or support."],
};

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && Boolean(item.trim())).slice(0, 10) : [];
}

export default async function CommunicationSettingsPage({ searchParams }: { searchParams: Promise<{ result?: string }> }) {
  const params = await searchParams;
  const db = await createStaffClient();
  const { data, error } = await db.rpc("member_communication_admin_get");
  if (error) return <PageFrame><PageIntro title="Communication settings" description="Private birthday and check-in email controls." />
    <EmptyPanel title="Access could not be verified" description="Only the owner and authorised full administrators can manage these settings." actions={<Link href={adminHref("/settings")}>Back to settings</Link>} /></PageFrame>;
  const value = data && typeof data === "object" ? data as Record<string, unknown> : {};
  const settings: Settings = {
    birthday_enabled: value.birthday_enabled === true,
    checkin_enabled: value.checkin_enabled === true,
    daily_limit: typeof value.daily_limit === "number" ? value.daily_limit : 50,
    birthday_messages: strings(value.birthday_messages).length ? strings(value.birthday_messages) : defaults.birthday_messages,
    checkin_messages: strings(value.checkin_messages).length ? strings(value.checkin_messages) : defaults.checkin_messages,
  };
  return <PageFrame className="ui-stack">
    <PageIntro title="Communication settings" description="Optional, private birthday and check-in emails. Both channels are off until you explicitly enable them." actions={<Link href={adminHref("/settings")} className="btn-secondary">Back to settings</Link>} />
    {params.result === "saved" ? <p role="status" className="ui-notice ui-notice--success">Communication settings saved. No email is sent by saving this form.</p> : null}
    {params.result === "invalid" ? <p role="alert" className="ui-notice ui-notice--danger">Use 1–50 recipients per day and 1–10 reviewed messages per channel, with each message under 500 characters.</p> : null}
    {params.result === "failed" ? <p role="alert" className="ui-notice ui-notice--danger">The settings could not be saved. Your previous settings were not changed.</p> : null}
    <Panel className="ui-stack">
      <SectionHeading title="Delivery controls" description="The daily limit is shared across birthday and check-in attempts. The database re-checks consent, confirmed email, suppression and duplicate delivery on every claim." />
      <form action={saveCommunicationSettings} className="ui-stack">
        <input type="hidden" name="timezone" value="Africa/Lagos" />
        <label className="ui-row"><input type="checkbox" name="birthday_enabled" value="true" defaultChecked={settings.birthday_enabled} /> Enable birthday emails</label>
        <label className="ui-row"><input type="checkbox" name="checkin_enabled" value="true" defaultChecked={settings.checkin_enabled} /> Enable check-in emails</label>
        <label className="ui-field"><span className="label">Shared daily recipient limit (1–50)</span><input className="input" type="number" name="daily_limit" min="1" max="50" step="1" defaultValue={settings.daily_limit} required /></label>
        <p className="ui-meta">At 50 per day, the maximum is 350 recipient attempts per seven-day week. Fewer recipients may be eligible; this is a cap, not a delivery guarantee.</p>
        <label className="ui-field"><span className="label">Birthday messages (one reviewed message per line)</span><textarea className="input" name="birthday_messages" rows={5} maxLength={6000} defaultValue={settings.birthday_messages.join("\n")} required /></label>
        <label className="ui-field"><span className="label">Check-in messages (one reviewed message per line)</span><textarea className="input" name="checkin_messages" rows={5} maxLength={6000} defaultValue={settings.checkin_messages.join("\n")} required /></label>
        <p className="ui-meta">Birthday dates are private month/day values. February 29 birthdays are sent on February 28 in non-leap years. Every email includes a private one-time unsubscribe link.</p>
        <BusySubmit className="btn-primary" pendingLabel="Saving…">Save communication settings</BusySubmit>
      </form>
    </Panel>
    <Panel className="ui-subtle">
      <SectionHeading title="Activation remains a separate gate" description="Saving settings does not apply the migration, configure Resend, schedule the cron endpoint or send a test email. Enable delivery only after the approved migration, provider checks and an authorized scheduler are in place." />
      <p className="ui-meta">Cron endpoint: <code>POST /api/cron/member-communication</code>. It requires the existing cron authorization header and returns counts only.</p>
    </Panel>
  </PageFrame>;
}
