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
