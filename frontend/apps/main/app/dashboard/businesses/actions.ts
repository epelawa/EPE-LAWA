"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "../../../lib/supabase";
import { formRateAllowance } from "../../../lib/form-server";
import { readResubmit, resubmitBusiness } from "../../../lib/business-resubmit";

function back(result: string, message: string): never {
  redirect(`/dashboard/businesses?result=${result}&message=${encodeURIComponent(message)}`);
}

/** "Edit and send again" on a rejected listing (Your businesses). */
export async function resubmitBusinessAction(form: FormData): Promise<void> {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/login?next=%2Fdashboard%2Fbusinesses");
  const parsed = readResubmit((key) => form.get(key));
  if (!parsed.ok) back("error", parsed.message);
  if (!(await formRateAllowance("business_submit"))) back("error", "Too many submissions from this network this hour. Please wait a while and try again.");
  const result = await resubmitBusiness(db, parsed.value);
  revalidatePath("/dashboard/businesses");
  back(result.ok ? "sent" : "error", result.message);
}
