import {  PageFrame, PageIntro, Panel, SubmitButton } from "@epelawa/ui";
import CapabilityPicker from "../../../components/roles-capability-picker";
import { CAPABILITY_GROUPS, type CapabilityGroup } from "../../../lib/capability-groups";
import { createStaffClient } from "../../../lib/supabase";
import { assignRole, deleteRole, demoteStaff, saveRole } from "./actions";
import styles from "./roles.module.css";

import ConfirmSubmit from "../../../components/confirm-submit";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

type Role = { id: string; name: string; description: string | null };
type Capability = { key: string; description: string | null };
type DirectoryEntry = { user_id: string; email: string; email_confirmed_at: string | null; is_active: boolean };
type Assignment = { user_id: string; role_id: string };
type RoleCapability = { role_id: string; capability: string };

function mergeGroups(catalogue: Capability[]): CapabilityGroup[] {
  const known = new Set(CAPABILITY_GROUPS.flatMap((group) => group.capabilities.map((item) => item.key)));
  const extra = catalogue
    .filter((item) => !known.has(item.key))
    .map((item) => ({ key: item.key, label: item.description || item.key }));
  if (extra.length > 0) {
    return [...CAPABILITY_GROUPS, { label: "Other", capabilities: extra }];
  }
  return CAPABILITY_GROUPS;
}

const DEMOTED: Record<string, { tone: "success" | "danger"; text: string }> = {
  done: { tone: "success", text: "Done. They are a normal member again." },
  self: { tone: "danger", text: "You cannot change your own role." },
  owner: { tone: "danger", text: "The two founding owner accounts always keep full access and can’t be changed." },
  invalid: { tone: "danger", text: "That person could not be found. Refresh and try again." },
  "owner-role": { tone: "danger", text: "The Owner role can’t be renamed or deleted — every account holding it would lose full access. Remove people from it instead." },
  "owner-exists": { tone: "danger", text: "There is already an Owner role. Give people that role instead of making a second one." },
  failed: { tone: "danger", text: "That did not work. Try again in a minute." },
};

export default async function RolesPage({ searchParams }: { searchParams?: Promise<{ demoted?: string }> }) {
  const demoted = DEMOTED[(await searchParams)?.demoted ?? ""];
  const denied = (
    <PageFrame>
      <PageIntro
        title="Roles"
        description="Role management is for accounts with the Owner role."
      />
    </PageFrame>
  );
  const db = await createStaffClient();
  const { data: allowed, error: authError } = await db.rpc("staff_roles_authorized");
  if (authError || allowed !== true) {
    return denied;
  }

  const [rolesResult, capsResult, directoryResult, assignmentsResult, roleCapsResult] = await Promise.all([
    db.from("staff_roles").select("id,name,description").order("name").limit(100),
    db.from("capabilities").select("key,description").order("key").limit(100),
    db.rpc("staff_role_staff_directory"),
    db.from("staff_role_assignments").select("user_id,role_id").limit(500),
    db.from("staff_role_capabilities").select("role_id,capability").limit(1000),
  ]);

  const roles = (rolesResult.data ?? []) as Role[];
  const capabilities = (capsResult.data ?? []) as Capability[];
  const directory = (directoryResult.data ?? []) as DirectoryEntry[];
  const assignments = (assignmentsResult.data ?? []) as Assignment[];
  const roleCaps = (roleCapsResult.data ?? []) as RoleCapability[];
  const groups = mergeGroups(capabilities);

  return (
    <PageFrame className="ui-stack">
      <PageIntro
        title="Roles"
        description="Choose a role to edit permissions or manage staff access. Changes take effect on protected requests."
      />
      {demoted ? <Panel role={demoted.tone === "danger" ? "alert" : "status"}><p>{demoted.text}</p></Panel> : null}
      <Panel className="ui-subtle"><p className="ui-meta" style={{ margin: 0 }}><strong>Owner role:</strong> anyone given the role named “Owner” has complete access — every permission, including roles, staff, grants, settings, the danger zone and any permission added later. Several accounts can hold it at once. Only the two founding accounts can’t be removed from it.</p></Panel>
      {rolesResult.error || capsResult.error ? (
        <Panel role="alert"><p>Role data is unavailable until the reviewed database migration is applied.</p></Panel>
      ) : null}

      <details className={styles.create}>
        <summary><span><strong>Create a role</strong><small>Start with a name, then choose the access it needs.</small></span><span className={styles.expandLabel}>Open form</span></summary>
        <form action={saveRole} className={`${styles.form} ui-stack-sm`}>
          <div className="ui-form-grid">
            <div className="ui-field"><label className="label" htmlFor="role-new-name">Role name</label><input className="input" id="role-new-name" name="name" required maxLength={80} /></div>
            <div className="ui-field"><label className="label" htmlFor="role-new-description">Description</label><input className="input" id="role-new-description" name="description" maxLength={500} /></div>
          </div>
          <fieldset className={styles.capabilities}>
            <legend>Capabilities</legend>
            <CapabilityPicker groups={groups} selected={[]} />
          </fieldset>
          <div className="ui-actions"><SubmitButton pendingLabel="Creating…" className="btn-primary" useLegacyClasses>Create role</SubmitButton></div>
        </form>
      </details>

      <section className={styles.roleList} aria-label="Configured roles">
      <h2>Configured roles <span>{roles.length}</span></h2>
      {roles.length === 0 ? <Panel><p>No roles are configured yet. Create one when you are ready.</p></Panel> : roles.map((role) => {
        const granted = roleCaps.filter((item) => item.role_id === role.id).map((item) => item.capability);
        const assignedCount = directory.filter((person) => assignments.some((item) => item.user_id === person.user_id && item.role_id === role.id)).length;
        return (
          <details key={role.id} className={styles.role}>
            <summary className={styles.roleSummary}>
              <span className={styles.roleName}><strong>{role.name}</strong><small>{role.description || "No description"}</small></span>
              <span className={styles.counts}><span>{granted.length} permissions</span><span>{assignedCount} staff</span><span className={styles.expandIcon} aria-hidden="true">⌄</span></span>
            </summary>
            <div className={styles.roleBody}>
            <details className={styles.section}>
              <summary>Edit role and permissions</summary>
            <form action={saveRole} className={`${styles.form} ui-stack-sm`}>
              <input type="hidden" name="id" value={role.id} />
              <div className="ui-form-grid">
                <div className="ui-field"><label className="label" htmlFor={`role-name-${role.id}`}>Role name</label><input className="input" id={`role-name-${role.id}`} name="name" required maxLength={80} defaultValue={role.name} /></div>
                <div className="ui-field"><label className="label" htmlFor={`role-description-${role.id}`}>Description</label><input className="input" id={`role-description-${role.id}`} name="description" maxLength={500} defaultValue={role.description ?? ""} /></div>
              </div>
              <fieldset className={styles.capabilities}>
                <legend>Capabilities</legend>
                <CapabilityPicker groups={groups} selected={granted} />
              </fieldset>
              <div className="ui-actions"><SubmitButton pendingLabel="Saving…" className="btn-primary" useLegacyClasses>Save role</SubmitButton></div>
            </form>
            </details>
            <form action={deleteRole}>
              <input type="hidden" name="id" value={role.id} />
              <ConfirmSubmit className="btn-secondary" message={"Delete the role \""+role.name+"\"? Staff members will lose its access immediately. This cannot be undone."}>Delete role</ConfirmSubmit>
            </form>

            <details className={styles.section}>
            <summary>Manage staff access <span>({directory.length} staff)</span></summary>
            <div className={styles.assignmentList}>
            {directory.length === 0 ? <p className="ui-muted">No staff profiles found.</p> : directory.map((person) => {
              const assigned = assignments.some((item) => item.user_id === person.user_id && item.role_id === role.id);
              return (
                <form key={`${person.user_id}-${role.id}`} action={assignRole} className={styles.assignment}>
                  <input type="hidden" name="user_id" value={person.user_id} />
                  <input type="hidden" name="role_id" value={role.id} />
                  <input type="hidden" name="assigned" value={String(!assigned)} />
                  <span>
                    {person.email}
                    {!person.email_confirmed_at ? " · email unverified" : ""}
                    {!person.is_active ? " · inactive" : ""}
                  </span>
                  <SubmitButton pendingLabel="Working…" className="btn-secondary" useLegacyClasses>{assigned ? "Remove role" : "Assign role"}</SubmitButton>
                </form>
              );
            })}
            </div>
            </details>
            </div>
          </details>
        );
      })}
      </section>

      <Panel>
        <h2>Make a staff member a normal member again</h2>
        <p className="ui-muted">They lose all admin access straight away. Their account, posts and comments stay. To add new staff, go to Members and choose Make staff.</p>
        {directory.length === 0 ? <p className="ui-muted">No staff yet.</p> : (
          <div className={styles.assignmentList}>
            {directory.map((person) => (
              <form key={`demote-${person.user_id}`} action={demoteStaff} className={styles.assignment}>
                <input type="hidden" name="user_id" value={person.user_id} />
                <span>{person.email}</span>
                <ConfirmSubmit className="btn-secondary" message={`Make ${person.email} a normal member again? They lose admin access straight away.`}>Make member again</ConfirmSubmit>
              </form>
            ))}
          </div>
        )}
      </Panel>
    </PageFrame>
  );
}
