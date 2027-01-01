"use server";
import "server-only";
import { revalidatePath } from "next/cache";
import { adminRedirect as redirect } from "../../../lib/admin-redirect";
import { adminHref } from "../../../lib/admin-path";
import { createStaffClient } from "../../../lib/supabase";

/** Clear one problem (id) or the whole list once it has been dealt with. */
export async function clearProblems(form: FormData) {
  const raw = form.get("id");
  // No id clears the whole list; an id that is present but malformed must never do that.
  if (raw !== null && !/^\d{1,15}$/.test(String(raw))) return await redirect(adminHref("/app-problems?cleared=failed"));
  const id = raw === null ? null : Number(raw);
  const db = await createStaffClient();
  const { error } = await db.rpc("app_error_clear", { p_id: id });
  revalidatePath("/admin/app-problems");
  revalidatePath("/app-problems");
  return await redirect(adminHref(`/app-problems?cleared=${error ? "failed" : id ? "one" : "all"}`));
}

/** Workflow changes retain report evidence; new occurrences can regress it. */
export async function incidentUpdate(form: FormData) {
  const id = String(form.get('id') ?? '');
  const state = String(form.get('state') ?? '');
  const note = String(form.get('note') ?? '').trim();
  if (!/^\d{1,15}$/.test(id) || !['acknowledged','investigating','resolved'].includes(state) || note.length > 1000) throw new Error('Invalid incident.');
  const db = await createStaffClient();
  const { error } = await db.rpc('operations_incident_save', { p_id: Number(id), p_state: state, p_note: note });
  if (error) throw new Error('Incident could not be updated. Check your permission and migration readiness.');
  revalidatePath('/admin/app-problems');
  revalidatePath('/app-problems');
}
export async function refreshLiveCache(form: FormData) {
  if (form.get('confirm') !== 'yes') throw new Error('Confirm the targeted refresh.');
  const db = await createStaffClient();
  const gate = await db.rpc('operations_recovery_audit');
  if (gate.error) throw new Error('Refresh not authorized or diagnostics migration unavailable.');
  const { invalidateLiveSnapshot } = await import('../../../../main/lib/live-snapshot-cache');
  const ok = await invalidateLiveSnapshot();
  const recorded = await db.rpc('operations_recovery_result', {p_ok:ok});
  if (recorded.error) throw new Error('Refresh attempted, but its audit result could not be recorded. Check provider evidence before retrying.');
  if (!ok) throw new Error('Cache service unavailable. Nothing else was cleared.');
  revalidatePath('/admin/app-problems');
}
