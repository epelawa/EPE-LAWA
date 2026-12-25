"use server";
import "server-only";
import { revalidatePath } from "next/cache";
import { adminRedirect as redirect } from "../../../lib/admin-redirect";
import { adminHref } from "../../../lib/admin-path";
import { createStaffClient } from "../../../lib/supabase";

export async function messageMember(form: FormData) {
  const db = await createStaffClient();
  const id = String(form.get("user_id") ?? "");
  const title = String(form.get("title") ?? "").trim();
  const body = String(form.get("body") ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(id) || !title || title.length > 140 || !body || body.length > 1000) return await redirect(adminHref("/members?status=message-failed"));
  const { error } = await db.rpc("admin_member_message", { p_user_id: id, p_title: title, p_body: body });
  if (error) return await redirect(adminHref("/members?status=message-failed"));
  revalidatePath("/admin/members"); revalidatePath("/members");
  return await redirect(adminHref("/members?status=sent"));
}
export async function deleteMember(form: FormData) {
  const db = await createStaffClient();
  const id = String(form.get("user_id") ?? "");
  const email = String(form.get("confirm_email") ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(id) || !email || form.get("confirmed") !== "yes") return await redirect(adminHref("/members?status=delete-confirm"));
  const { error } = await db.rpc("admin_member_delete", { p_user_id: id, p_confirm_email: email });
  if (error) {
    const reason = error.message === "forbidden" ? "delete-denied"
      : error.message === "member_delete_forbidden" || error.message === "member_not_found" ? "delete-mismatch"
      : "delete-failed";
    if (reason === "delete-failed") console.error("admin_member_delete failed", { code: error.code, message: error.message?.slice(0, 80) });
    return await redirect(adminHref(`/members?status=${reason}`));
  }
  revalidatePath("/admin/members"); revalidatePath("/members");
  return await redirect(adminHref("/members?status=deleted"));
}

/** Make a member staff with one role (owner only; the database checks again). */
export async function makeStaff(form: FormData) {
  const db = await createStaffClient();
  const id = String(form.get("user_id") ?? "");
  const role = String(form.get("role_id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[0-9a-f-]{36}$/i.test(role)) return await redirect(adminHref("/members?status=staff-pick"));
  const { error } = await db.rpc("staff_member_elevate", { p_user_id: id, p_role_id: role });
  if (error) {
    const reason = error.message === "member_not_verified" ? "staff-unverified"
      : error.message === "role_management_forbidden" ? "delete-denied"
      : "staff-failed";
    return await redirect(adminHref(`/members?status=${reason}`));
  }
  revalidatePath("/admin/members"); revalidatePath("/members"); revalidatePath("/admin/roles"); revalidatePath("/roles");
  return await redirect(adminHref("/members?status=staff-made"));
}
