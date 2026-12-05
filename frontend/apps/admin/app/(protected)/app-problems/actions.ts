"use server";
import "server-only";
import { revalidatePath } from "next/cache";
import { adminRedirect as redirect } from "../../../lib/admin-redirect";
import { adminHref } from "../../../lib/admin-path";
import { createStaffClient } from "../../../lib/supabase";

/** Clear one problem (id) or the whole list once it has been dealt with. */
export async function clearProblems(form: FormData) {
  const raw = String(form.get("id") ?? "");
  const id = /^\d{1,18}$/.test(raw) ? Number(raw) : null;
  const db = await createStaffClient();
  const { error } = await db.rpc("app_error_clear", { p_id: id });
  revalidatePath("/admin/app-problems");
  revalidatePath("/app-problems");
  return await redirect(adminHref(`/app-problems?cleared=${error ? "failed" : id ? "one" : "all"}`));
}
