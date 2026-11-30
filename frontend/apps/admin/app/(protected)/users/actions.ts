"use server";
import "server-only";
import { revalidatePath } from "next/cache";
import { createStaffClient } from "../../../lib/supabase";

async function primaryAdmin() {
  const db = await createStaffClient();
  const { data, error } = await db.rpc("staff_roles_authorized");
  if (error || data !== true) throw new Error("Only the verified primary administrator may manage staff.");
  return db;
}
export async function setStaffActive(form: FormData) {
  const db = await primaryAdmin();
  const userId = String(form.get("user_id") ?? "");
  const active = String(form.get("active")) === "true";
  if (!/^[0-9a-f-]{36}$/i.test(userId)) throw new Error("Invalid staff account.");
  const { error } = await db.rpc("staff_user_set_active", { p_user_id: userId, p_active: active });
  if (error) throw new Error("Activation change was rejected.");
  revalidatePath("/users");
}
export async function inviteStaff(form: FormData) {
  await primaryAdmin();
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new Error("Enter a valid email address.");
  // EPE LAWA sends the invitation itself (Resend); Supabase sends no auth email.
  // No credentials or invitation tokens are logged or returned.
  const { authAdmin, lookupAccount, sendPasswordReset } = await import("../../../../main/lib/auth-email/service");
  let admin;
  try { admin = authAdmin(); } catch { throw new Error("Invitations are unavailable: the server-side invite configuration is missing."); }
  let account = await lookupAccount(admin, email);
  let userId = account?.id ?? null;
  if (!userId) {
    const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: false });
    if (error || !data.user) throw new Error("The staff invitation could not be created.");
    userId = data.user.id;
    account = { id: userId, confirmed: false, displayName: null, hasPassword: false };
  }
  const { error: profileError } = await admin.from("staff_profiles").upsert({ user_id: userId, is_active: false }, { onConflict: "user_id" });
  if (profileError) throw new Error("Staff activation is pending administrator review.");
  // An existing account keeps its password; a new one gets a one-use "set your password" link.
  if (!account?.hasPassword) {
    const sent = await sendPasswordReset(admin, { id: userId, email, name: account?.displayName ?? null }, true);
    if (sent.status !== "sent") throw new Error(sent.status === "cooldown" ? "An invitation was sent a moment ago. Try again in a minute." : "The staff invitation email could not be sent.");
  }
  revalidatePath("/users");
}
