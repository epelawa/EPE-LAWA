import {  PageFrame, PageIntro, Panel, SubmitButton, Notice } from "@epelawa/ui";

const STATUS: Record<string, { tone: "success" | "warning" | "danger"; text: string }> = {
  activated: { tone: "success", text: "Staff account activated." },
  deactivated: { tone: "success", text: "Staff account deactivated. They can no longer open the admin area." },
  invited: { tone: "success", text: "Invitation sent." },
  self: { tone: "warning", text: "You can’t change the activation of your own account." },
  primary: { tone: "warning", text: "The primary administrator can’t be deactivated." },
  missing: { tone: "warning", text: "That account has no staff profile, so there is nothing to change." },
  denied: { tone: "danger", text: "Only the verified primary administrator can manage staff." },
  invalid: { tone: "danger", text: "That staff account reference was not valid. Reload the page and try again." },
  "activation-failed": { tone: "danger", text: "The change could not be saved. Try again shortly." },
  "invite-email": { tone: "warning", text: "Enter a valid email address." },
  "invite-config": { tone: "danger", text: "Invitations are unavailable: the server-side invite configuration is missing." },
  "invite-failed": { tone: "danger", text: "The staff invitation could not be created." },
  "invite-cooldown": { tone: "warning", text: "An invitation was sent a moment ago. Try again in a minute." },
  "invite-mail": { tone: "danger", text: "The staff invitation email could not be sent." },
};
import { createStaffClient } from "../../../lib/supabase";
import { inviteStaff, setStaffActive } from "./actions";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export default async function StaffUsersPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string }> }) {
  const { q = "", status } = await searchParams;
  const notice = status ? STATUS[status] : undefined;
  const search = q.trim().slice(0, 100);
  const db = await createStaffClient();
  const { data: authorized, error: authError } = await db.rpc("staff_roles_authorized");
  if (authError || authorized !== true) return <PageFrame><PageIntro title="Staff users" description="This directory is restricted to the verified primary administrator." /></PageFrame>;
  const { data, error } = await db.rpc("staff_role_staff_directory", { p_search: search, p_limit: 50 });
  const configured = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.ADMIN_ORIGIN);
  const staff = (data ?? []) as {user_id:string;email:string;email_verified:boolean;is_active:boolean;role_ids:string[]}[];
  const { data: authData } = await db.auth.getUser();
  const currentUserId = authData.user?.id;
  return <PageFrame><PageIntro title="Staff users" description="Staff-only accounts and access state. Member accounts and member data are not included." />
    {notice ? <Notice tone={notice.tone} role={notice.tone === "success" ? "status" : "alert"}>{notice.text}</Notice> : null}
    <Panel><h2>Invite staff</h2>{configured ? <form action={inviteStaff} className="ui-row"><label>Email address<input name="email" type="email" required maxLength={254} autoComplete="email" /></label><SubmitButton pendingLabel="Sending…" className="btn-primary" useLegacyClasses>Send invitation</SubmitButton></form> : <p role="status">Staff invitations are not switched on for this deployment yet. No invite has been sent — ask the site owner to enable them.</p>}</Panel>
    <Panel><h2>Staff directory</h2><form method="get" className="ui-row"><label htmlFor="staff-search">Search email</label><input id="staff-search" name="q" defaultValue={search} maxLength={100} /><button type="submit">Search</button></form>
    {error ? <p role="status">Staff directory unavailable until the reviewed role migration is approved and applied.</p> : staff.length ? <ul>{staff.map(user=><li key={user.user_id} className="ui-row"><span><strong>{user.email}</strong> · {user.email_verified ? "Verified" : "Unverified"} · {user.is_active ? "Active" : "Inactive"}</span><form action={setStaffActive}><input type="hidden" name="user_id" value={user.user_id}/><input type="hidden" name="active" value={String(!user.is_active)}/><SubmitButton pendingLabel="Working…" className="btn-secondary" disabled={user.user_id === currentUserId} useLegacyClasses>{user.is_active ? "Deactivate" : "Activate"}</SubmitButton></form></li>)}</ul> : <p>No staff accounts found.</p>}</Panel>
  </PageFrame>;
}
