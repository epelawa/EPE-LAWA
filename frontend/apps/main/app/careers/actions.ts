"use server";

import { revalidatePath } from "next/cache";
import { formAdminClient, formRateAllowance, formRateMessage } from "../../lib/form-server";
import { humanCheckFailedMessage, verifyHumanCheck } from "../../lib/human-check";
import { resolvePublicSubmitter } from "../../lib/public-submitter";

export type ApplicationState = { status: "idle" | "success" | "error"; message: string };
const field = (f: FormData, k: string) => { const v = f.get(k); return typeof v === "string" ? v.trim() : ""; };
const fail = (message: string): ApplicationState => ({ status: "error", message });

export async function submitJobApplication(_previous: ApplicationState, f: FormData): Promise<ApplicationState> {
  const who = await resolvePublicSubmitter(f);
  if (!who.ok) return fail(who.message);

  const jobId = field(f, "job_id");
  const fullName = field(f, "full_name");
  const email = field(f, "email");
  const phone = field(f, "phone");
  const note = field(f, "note");

  if (!/^[0-9a-f-]{36}$/i.test(jobId)) return fail("Choose the role you are applying for.");
  if (fullName.length < 2 || fullName.length > 160) return fail("Enter your full name.");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254) return fail("Enter a valid email address.");
  if (phone && !/^\+?[0-9][0-9 ()-]{6,19}$/.test(phone)) return fail("Enter a valid phone number.");
  if (note.length > 3000) return fail("Keep the cover note under 3000 characters.");

  if ((await verifyHumanCheck(f, "careers")) === "fail") return fail(humanCheckFailedMessage);
  if (!(await formRateAllowance("job_application"))) return await fail(await formRateMessage());

  let db: ReturnType<typeof formAdminClient>;
  try { db = formAdminClient(); } catch { return fail("Applications are temporarily unavailable. Nothing was saved — please try again shortly."); }

  const { data: job } = await db.from("job_postings").select("id").eq("id", jobId).eq("status", "open").maybeSingle();
  if (!job) return fail("This role is no longer open. Check the listings for other openings.");

  const { data: created, error } = await db.from("job_applications").insert({
    job_id: jobId,
    full_name: fullName,
    email,
    phone: phone || null,
    note: note || null,
  }).select("id").single();
  if (error || !created?.id) {
    console.error("Job application insert failed", error?.code);
    return fail("Your application could not be saved. Please try again in a moment.");
  }

  try { revalidatePath("/careers"); } catch { /* cache revalidation is best effort */ }
  return { status: "success", message: "Application received. Our team reviews every application and will reach out through the contact details you provided." };
}
