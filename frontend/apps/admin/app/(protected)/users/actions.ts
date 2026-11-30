"use server";
import "server-only";
import { revalidatePath } from "next/cache";
import { createStaffClient } from "../../../lib/supabase";
import { adminRedirect as redirect } from "../../../lib/admin-redirect";
import { adminHref } from "../../../lib/admin-path";

/** Server actions here never throw at the page: a throw replaced the whole staff page with the error screen. */
async function back(status: string): Promise<never> {
  return await redirect(adminHref(`/users?status=${status}`)) as never;
}

async function primaryAdmin() {
  const db = await createStaffClient();
  const { data, error } = await db.rpc("staff_roles_authorized");
  if (error || data !== true) throw new Error("Only the verified primary administrator may manage staff.");
  return db;
}
export async function setStaffActive(form: FormData) {
  let db;
  try { db = await primaryAdmin(); } catch { return back("denied"); }
  const userId = String(form.get("user_id") ?? "");
  const active = String(form.get("active")) === "true";
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return back("invalid");
  const { error } = await db.rpc("staff_user_set_active", { p_user_id: userId, p_active: active });
  if (error) {
    const reason = error.message === "self_activation_change_forbidden" ? "self"
      : error.message === "primary_admin_immutable" ? "primary"
      : error.message === "staff_profile_required" ? "missing"
      : error.message === "role_management_forbidden" ? "denied" : "activation-failed";
    if (reason === "activation-failed") console.error("staff_user_set_active failed", { code: error.code });
    return back(reason);
  }
  revalidatePath("/users"); revalidatePath("/admin/users");
  return back(active ? "activated" : "deactivated");
}
export async function inviteStaff(form: FormData) {
  try { await primaryAdmin(); } catch { return back("denied"); }
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return back("invite-email");
  // EPE LAWA sends the invitation itself (Resend); Supabase sends no auth email.
  // No credentials or invitation tokens are logged or returned.
  const { authAdmin, lookupAccount, sendPasswordReset } = await import("../../../../main/lib/auth-email/service");
  let admin;
  try { admin = authAdmin(); } catch { return back("invite-config"); }
  let account = await lookupAccount(admin, email);
  let userId = account?.id ?? null;
  if (!userId) {
    const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: false });
    if (error || !data.user) return back("invite-failed");
    userId = data.user.id;
    account = { id: userId, confirmed: false, displayName: null, hasPassword: false };
  }
  const { error: profileError } = await admin.from("staff_profiles").upsert({ user_id: userId, is_active: false }, { onConflict: "user_id" });
  if (profileError) return back("invite-failed");
  // An existing account keeps its password; a new one gets a one-use "set your password" link.
  if (!account?.hasPassword) {
    const sent = await sendPasswordReset(admin, { id: userId, email, name: account?.displayName ?? null }, true);
    if (sent.status !== "sent") return back(sent.status === "cooldown" ? "invite-cooldown" : "invite-mail");
  }
  revalidatePath("/users"); revalidatePath("/admin/users");
  return back("invited");
}
