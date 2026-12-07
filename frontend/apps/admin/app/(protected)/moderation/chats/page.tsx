import Link from "../../../../components/admin-link";
import type { ReactNode } from "react";
import { EmptyPanel, Notice, PageFrame, PageIntro, Panel, SectionHeading, StatusBadge, SubmitButton } from "@epelawa/ui";
import { createStaffClient } from "../../../../lib/supabase";
import { adminHref } from "../../../../lib/admin-path";
import ConfirmSubmit from "../../../../components/confirm-submit";
import {
  CHAT_ADMIN_ERRORS, CHAT_REPORT_REASONS, DURATIONS, REPORT_ACTIONS, RESTRICTION_LABEL,
  chatName, personName, reportedText,
  type ChatOverview, type ChatReport, type Restriction, type StaffGroup,
} from "../../../../lib/chat-moderation";
import { chatAct, createChannel, postAsEpeLawa, resolveChatReport, setChatLimits, setWordFilter, updateGeneralGroup } from "./actions";

const TABS = [
  { key: "reports", label: "Reports" },
  { key: "groups", label: "Groups" },
  { key: "people", label: "People" },
  { key: "general", label: "General Group & channels" },
  { key: "safety", label: "Filters & limits" },
] as const;
type Tab = (typeof TABS)[number]["key"];

const RESULT_COPY: Record<string, string> = {
  dismissed: "Report dismissed.", actioned: "Done. The action was recorded with your reason.", saved: "Saved.",
  posted: "Posted.", created: "Channel created.", removed: "Removed.",
};

function when(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-NG", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Africa/Lagos" });
}

function Shell({ tab, children }: { tab: Tab; children: ReactNode }) {
  return <PageFrame className="ui-stack">
    <PageIntro title="Chat moderation" description="Village Square chats: member reports, groups, restrictions, the General Group, channels and safety limits. Every action needs a reason and is recorded." />
    <nav className="ui-actions" aria-label="Chat moderation sections" style={{ flexWrap: "wrap" }}>
      {TABS.map((item) => <Link key={item.key} href={`/moderation/chats?tab=${item.key}`} className={item.key === tab ? "btn-primary" : "btn-secondary"} aria-current={item.key === tab ? "page" : undefined}>{item.label}</Link>)}
    </nav>
    {children}
  </PageFrame>;
}

function Reason({ id, label = "Reason (kept in the record; the member sees it for warnings and restrictions)" }: { id: string; label?: string }) {
  return <div className="ui-field"><label className="label" htmlFor={id}>{label}</label><textarea className="input" id={id} name="reason" required minLength={3} maxLength={1000} rows={2} /></div>;
}

function Duration({ id }: { id: string }) {
  return <div className="ui-field"><label className="label" htmlFor={id}>For how long (mute and suspend)</label>
    <select className="input" id={id} name="hours" defaultValue="168">{DURATIONS.map((d) => <option key={d.hours} value={d.hours}>{d.label}</option>)}</select></div>;
}

export default async function ChatModerationPage({ searchParams }: { searchParams: Promise<{ tab?: string; result?: string; status?: string; q?: string }> }) {
  const params = await searchParams;
  const tab: Tab = TABS.some((item) => item.key === params.tab) ? params.tab as Tab : "reports";
  const supabase = await createStaffClient();
  const access = await supabase.rpc("chat_is_staff");
  if (access.error) return <Shell tab={tab}><Notice tone="danger" role="alert"><SectionHeading title="Unable to verify access" description="Try again shortly. Nothing has been shown." /></Notice></Shell>;
  if (access.data !== true) return <Shell tab={tab}><Notice tone="danger" role="alert"><SectionHeading title="Access denied" description="Your staff account can't moderate chats." /></Notice></Shell>;

  const overview = await supabase.rpc("staff_chat_overview");
  const data = (overview.data ?? null) as ChatOverview | null;
  const result = params.result ?? "";
  const notice = result.startsWith("error-")
    ? <Notice tone="danger" role="alert">{CHAT_ADMIN_ERRORS[result.slice(6)] ?? "That didn't go through. Nothing was changed; please try again."}</Notice>
    : RESULT_COPY[result] ? <Notice tone="success" role="status">{RESULT_COPY[result]}</Notice> : null;

  const stats = data?.stats;
  const header = <>
    {notice}
    {stats ? <div className="ui-meta" aria-label="Chat totals"><span>{stats.open_reports} open {stats.open_reports === 1 ? "report" : "reports"}</span><span aria-hidden="true">·</span><span>{stats.groups} groups</span><span aria-hidden="true">·</span><span>{stats.messages_today} messages today</span><span aria-hidden="true">·</span><span>{stats.restricted} restricted</span></div> : null}
  </>;

  if (tab === "reports") {
    const status = ["open", "actioned", "dismissed", "all"].includes(params.status ?? "") ? params.status! : "open";
    const { data: rows, error } = await supabase.rpc("staff_chat_reports", { p_status: status, p_limit: 150 });
    const reports = (rows ?? []) as ChatReport[];
    return <Shell tab={tab}>{header}
      <Panel>
        <SectionHeading title="Reports" description="Newest first. For encrypted chats you only see what the reporter chose to share." />
        <nav className="ui-actions" aria-label="Report status">{["open", "actioned", "dismissed", "all"].map((s) => <Link key={s} className={s === status ? "btn-primary" : "btn-ghost"} href={`/moderation/chats?tab=reports&status=${s}`}>{s[0].toUpperCase() + s.slice(1)}</Link>)}</nav>
        {error ? <Notice tone="danger" role="alert">Reports couldn't be loaded. Please try again.</Notice>
          : !reports.length ? <EmptyPanel title={status === "open" ? "No open reports" : "No reports here"} description="Member reports from chats appear here." />
          : <div className="ui-stack-sm">{reports.map((report) => {
            const said = reportedText(report);
            return <article key={report.id} className="ui-item ui-stack-sm" aria-labelledby={`r-${report.id}`}>
              <div className="ui-row">
                <div className="ui-stack-sm">
                  <h3 className="ui-item-title" id={`r-${report.id}`}>{report.target_kind === "group" ? `Group: ${chatName(report.conversation)}` : `About ${personName(report.target)}`}</h3>
                  <div className="ui-meta"><span>From {personName(report.reporter)}</span><span aria-hidden="true">·</span><span>{report.conversation ? `In ${chatName(report.conversation)}` : "Profile report"}</span><span aria-hidden="true">·</span><time dateTime={report.created_at}>{when(report.created_at)}</time></div>
                </div>
                <StatusBadge tone={report.status === "open" ? "warning" : "neutral"}>{CHAT_REPORT_REASONS[report.reason] ?? report.reason}</StatusBadge>
              </div>
              {said ? <blockquote className="ui-subtle">{said}</blockquote> : null}
              {report.details ? <p><strong>Reporter's note:</strong> {report.details}</p> : null}
              {report.target?.restriction ? <p className="ui-meta">Currently: {RESTRICTION_LABEL[report.target.restriction] ?? report.target.restriction}</p> : null}
              {report.status === "open" ? <form action={resolveChatReport} className="ui-stack-sm">
                <input type="hidden" name="reportId" value={report.id} />
                <div className="ui-form-grid">
                  <div className="ui-field"><label className="label" htmlFor={`a-${report.id}`}>Decision</label>
                    <select className="input" id={`a-${report.id}`} name="action" defaultValue="dismiss">{REPORT_ACTIONS.filter((a) => (a.value !== "delete_message" || report.message) && (a.value !== "disable_group" || (report.conversation && !["general", "dm"].includes(report.conversation.kind)))).map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}</select></div>
                  <Duration id={`h-${report.id}`} />
                  <Reason id={`n-${report.id}`} />
                </div>
                <div className="ui-actions"><SubmitButton pendingLabel="Saving…" className="btn-primary" useLegacyClasses>Record decision</SubmitButton></div>
              </form> : <p className="ui-meta">{report.status === "dismissed" ? "Dismissed" : `Action: ${report.action}`}{report.resolution_note ? ` · ${report.resolution_note}` : ""}</p>}
            </article>;
          })}</div>}
      </Panel>
    </Shell>;
  }

  if (tab === "groups") {
    const query = (params.q ?? "").slice(0, 80);
    const { data: rows, error } = await supabase.rpc("staff_chat_groups", { p_query: query || null, p_limit: 150 });
    const groups = (rows ?? []) as StaffGroup[];
    return <Shell tab={tab}>{header}
      <Panel>
        <SectionHeading title="Groups and channels" description="Disable a group to stop everyone posting (members see your reason), or remove it for good." />
        <form className="ui-actions" action={adminHref("/moderation/chats")}><input type="hidden" name="tab" value="groups" /><label className="sr-only" htmlFor="group-q">Search groups</label><input id="group-q" className="input" name="q" defaultValue={query} placeholder="Search by name" /><button className="btn-secondary" type="submit">Search</button></form>
        {error ? <Notice tone="danger" role="alert">Groups couldn't be loaded. Please try again.</Notice>
          : !groups.length ? <EmptyPanel title="No groups found" description={query ? "Try another name." : "Groups appear here once members create them."} />
          : <ul className="ui-list ui-stack-sm">{groups.map((group) => <li key={group.id}><Panel className="ui-stack-sm">
            <div className="ui-row">
              <div className="ui-stack-sm">
                <h3 className="ui-item-title">{group.title}</h3>
                <p className="ui-meta">{group.kind === "channel" ? "Channel" : group.visibility === "public" ? "Public group" : "Private group"} · {group.members} {group.members === 1 ? "member" : "members"}{group.owner ? ` · owner ${group.owner}` : ""}{group.last_message_at ? ` · active ${when(group.last_message_at)}` : ""}</p>
                {group.disabled_reason ? <p className="ui-meta">Disabled: {group.disabled_reason}</p> : null}
              </div>
              <div className="ui-actions">{group.reports ? <StatusBadge tone="warning">{group.reports} open {group.reports === 1 ? "report" : "reports"}</StatusBadge> : null}{group.disabled ? <StatusBadge tone="danger">Disabled</StatusBadge> : null}</div>
            </div>
            <form action={chatAct} className="ui-stack-sm ui-divider">
              <input type="hidden" name="tab" value="groups" /><input type="hidden" name="conversationId" value={group.id} />
              <Reason id={`g-${group.id}`} label="Reason (shown to the group's members when it's disabled)" />
              <div className="ui-actions">
                {group.disabled
                  ? <ConfirmSubmit name="action" value="enable_group" message={`Turn “${group.title}” back on?`} confirmLabel="Turn on" className="btn-secondary">Turn back on</ConfirmSubmit>
                  : <ConfirmSubmit name="action" value="disable_group" message={`Disable “${group.title}”? Nobody can post until you turn it back on.`} confirmLabel="Disable" className="btn-secondary">Disable</ConfirmSubmit>}
                <ConfirmSubmit name="action" value="remove_group" message={`Remove “${group.title}” for good? Members lose it from their chats.`} confirmLabel="Remove" className="btn-danger">Remove</ConfirmSubmit>
              </div>
            </form>
          </Panel></li>)}</ul>}
      </Panel>
    </Shell>;
  }

  if (tab === "people") {
    const { data: rows, error } = await supabase.rpc("staff_chat_restrictions");
    const people = (rows ?? []) as Restriction[];
    return <Shell tab={tab}>{header}
      <Panel>
        <SectionHeading title="Restricted members" description="Members who can't send, are suspended or are banned from chats. Restrict someone from a report; lift it here." />
        {error ? <Notice tone="danger" role="alert">This list couldn't be loaded. Please try again.</Notice>
          : !people.length ? <EmptyPanel title="Nobody is restricted" description="Restrictions you set from reports appear here." />
          : <ul className="ui-list ui-stack-sm">{people.map((person) => <li key={person.user_id}><Panel className="ui-stack-sm">
            <div className="ui-row"><div className="ui-stack-sm"><h3 className="ui-item-title">{personName(person)}</h3><p className="ui-meta">{person.until ? `Until ${when(person.until)}` : "Until lifted"}{person.reason ? ` · ${person.reason}` : ""}</p></div><StatusBadge tone="danger">{RESTRICTION_LABEL[person.level]}</StatusBadge></div>
            <form action={chatAct} className="ui-stack-sm ui-divider">
              <input type="hidden" name="tab" value="people" /><input type="hidden" name="userId" value={person.user_id} />
              <Reason id={`p-${person.user_id}`} label="Reason for lifting it" />
              <div className="ui-actions"><ConfirmSubmit name="action" value="unban" message={`Lift the restriction on ${person.display_name}?`} confirmLabel="Lift" className="btn-secondary">Lift restriction</ConfirmSubmit></div>
            </form>
          </Panel></li>)}</ul>}
      </Panel>
    </Shell>;
  }

  if (tab === "general") {
    const general = data?.general;
    return <Shell tab={tab}>{header}
      {!general ? <Notice tone="danger" role="alert">The General Group couldn't be loaded. Please try again.</Notice> : <>
        <Panel>
          <SectionHeading title="General Group" description={`Everyone is in it (${general.members} members). People can mute it but can't leave. Encrypted in transit and at rest.`} />
          <form action={updateGeneralGroup} className="ui-stack-sm">
            <div className="ui-form-grid">
              <div className="ui-field"><label className="label" htmlFor="gg-title">Name</label><input className="input" id="gg-title" name="title" defaultValue={general.title} maxLength={80} required /></div>
              <div className="ui-field"><label className="label" htmlFor="gg-about">Description</label><textarea className="input" id="gg-about" name="about" defaultValue={general.about ?? ""} maxLength={500} rows={2} /></div>
              <div className="ui-field"><label className="label" htmlFor="gg-rules">Rules (shown to members)</label><textarea className="input" id="gg-rules" name="rules" defaultValue={general.rules ?? ""} maxLength={4000} rows={4} /></div>
              <div className="ui-field"><label className="label" htmlFor="gg-policy">Who can post</label><select className="input" id="gg-policy" name="post_policy" defaultValue={general.post_policy}><option value="all">Everyone</option><option value="admins">Only admins</option></select></div>
              <div className="ui-field"><label className="label" htmlFor="gg-slow">Slow mode (seconds between messages, 0 = off)</label><input className="input" id="gg-slow" name="slow_mode_seconds" type="number" min={0} max={3600} defaultValue={general.slow_mode_seconds} /></div>
              <label className="ui-field"><span className="label">Lock</span><span><input type="checkbox" name="locked" defaultChecked={general.locked} /> Locked: nobody can post</span></label>
            </div>
            <div className="ui-actions"><SubmitButton pendingLabel="Saving…" className="btn-primary" useLegacyClasses>Save General Group</SubmitButton></div>
          </form>
        </Panel>
        <Panel>
          <SectionHeading title="Post or announce" description="Post into the General Group or a channel. An announcement alerts every member's phone." />
          <form action={postAsEpeLawa} className="ui-stack-sm">
            <div className="ui-form-grid">
              <div className="ui-field"><label className="label" htmlFor="post-where">Where</label><select className="input" id="post-where" name="conversationId" defaultValue={general.id}><option value={general.id}>General Group</option>{(data?.channels ?? []).filter((c) => !c.disabled).map((c) => <option key={c.id} value={c.id}>Channel: {c.title}</option>)}</select></div>
              <div className="ui-field"><label className="label" htmlFor="post-body">Message</label><textarea className="input" id="post-body" name="body" required maxLength={4000} rows={4} /></div>
              <div className="ui-field"><label className="label" htmlFor="post-as">Post as</label><select className="input" id="post-as" name="as_org" defaultValue="on"><option value="on">Epe Lawa</option><option value="off">Myself</option></select></div>
              <label className="ui-field"><span className="label">Options</span><span><input type="checkbox" name="announce" /> Announcement (alerts everyone)</span><span><input type="checkbox" name="pin" /> Pin it</span></label>
            </div>
            <div className="ui-actions"><ConfirmSubmit message="Post this now? Everyone in the chat will see it." confirmLabel="Post" className="btn-primary">Post</ConfirmSubmit></div>
          </form>
        </Panel>
        <Panel>
          <SectionHeading title="Broadcast channels" description="Only admins post in channels; members follow them." />
          {(data?.channels ?? []).length ? <ul className="ui-list ui-stack-sm">{data!.channels.map((c) => <li key={c.id} className="ui-row"><span><strong>{c.title}</strong> · {c.members} {c.members === 1 ? "follower" : "followers"}{c.about ? ` · ${c.about}` : ""}</span>{c.disabled ? <StatusBadge tone="danger">Disabled</StatusBadge> : null}</li>)}</ul> : <p className="ui-subtle">No channels yet.</p>}
          <form action={createChannel} className="ui-stack-sm ui-divider">
            <div className="ui-form-grid">
              <div className="ui-field"><label className="label" htmlFor="ch-title">Channel name</label><input className="input" id="ch-title" name="title" required maxLength={80} /></div>
              <div className="ui-field"><label className="label" htmlFor="ch-about">What it's for</label><input className="input" id="ch-about" name="about" maxLength={500} /></div>
            </div>
            <div className="ui-actions"><SubmitButton pendingLabel="Creating…" className="btn-secondary" useLegacyClasses>Create channel</SubmitButton></div>
          </form>
        </Panel>
      </>}
    </Shell>;
  }

  const limits = data?.limits;
  const filters = data?.filters ?? [];
  return <Shell tab={tab}>{header}
    <Panel>
      <SectionHeading title="Word filters" description="Apply to the General Group and channels. Private chats and groups are end-to-end encrypted, so they can't be filtered; members report instead." />
      {filters.length ? <ul className="ui-list ui-stack-sm">{filters.map((f) => <li key={f.id} className="ui-row"><span><strong>{f.phrase}</strong> · {f.action === "block" ? "Blocked" : "Flagged for review"}</span>
        <form action={setWordFilter}><input type="hidden" name="phrase" value={f.phrase} /><input type="hidden" name="remove" value="1" /><ConfirmSubmit message={`Remove the filter “${f.phrase}”?`} confirmLabel="Remove" className="btn-ghost">Remove</ConfirmSubmit></form></li>)}</ul> : <p className="ui-subtle">No filters yet.</p>}
      <form action={setWordFilter} className="ui-stack-sm ui-divider">
        <div className="ui-form-grid">
          <div className="ui-field"><label className="label" htmlFor="wf-phrase">Word or phrase</label><input className="input" id="wf-phrase" name="phrase" required minLength={2} maxLength={80} /></div>
          <div className="ui-field"><label className="label" htmlFor="wf-action">What happens</label><select className="input" id="wf-action" name="action" defaultValue="block"><option value="block">Block the message</option><option value="flag">Allow but flag for review</option></select></div>
        </div>
        <div className="ui-actions"><SubmitButton pendingLabel="Saving…" className="btn-secondary" useLegacyClasses>Add filter</SubmitButton></div>
      </form>
    </Panel>
    <Panel>
      <SectionHeading title="Limits" description="Applied straight away for everyone." />
      {!limits ? <Notice tone="danger" role="alert">Limits couldn't be loaded. Please try again.</Notice> : <form action={setChatLimits} className="ui-stack-sm">
        <div className="ui-form-grid">
          <div className="ui-field"><label className="label" htmlFor="l-members">Most members in a group (3–1024)</label><input className="input" id="l-members" name="max_group_members" type="number" min={3} max={1024} defaultValue={limits.max_group_members} /></div>
          <div className="ui-field"><label className="label" htmlFor="l-file">Largest file, MB (1–200)</label><input className="input" id="l-file" name="max_file_mb" type="number" min={1} max={200} defaultValue={limits.max_file_mb} /></div>
          <div className="ui-field"><label className="label" htmlFor="l-retention">Keep General Group messages, days (0 = forever, up to 3650)</label><input className="input" id="l-retention" name="general_retention_days" type="number" min={0} max={3650} defaultValue={limits.general_retention_days} /></div>
          <div className="ui-field"><label className="label" htmlFor="l-new">New-account period, hours (0–720)</label><input className="input" id="l-new" name="new_account_hours" type="number" min={0} max={720} defaultValue={limits.new_account_hours} /></div>
          <div className="ui-field"><label className="label" htmlFor="l-daily">Messages a day for new accounts (1–1000)</label><input className="input" id="l-daily" name="new_account_daily_messages" type="number" min={1} max={1000} defaultValue={limits.new_account_daily_messages} /></div>
          <div className="ui-field"><label className="label" htmlFor="l-edit">Edit window, minutes (1–120)</label><input className="input" id="l-edit" name="edit_minutes" type="number" min={1} max={120} defaultValue={limits.edit_minutes} /></div>
        </div>
        <div className="ui-actions"><SubmitButton pendingLabel="Saving…" className="btn-primary" useLegacyClasses>Save limits</SubmitButton></div>
      </form>}
    </Panel>
  </Shell>;
}
