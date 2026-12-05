"use server";

import { revalidatePath } from "next/cache";
import { refreshPublic } from "../../../lib/public-refresh";
import { adminRedirect as redirect } from "../../../lib/admin-redirect";
import { createStaffClient } from "../../../lib/supabase";
import { adminHref } from "../../../lib/admin-path";

const val = (form: FormData, key: string) => {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
};

async function finish(error?: string): Promise<never> {
  revalidatePath(adminHref("/careers"));
  refreshPublic("careers");
  return await redirect(adminHref(`/careers${error ? `?error=${encodeURIComponent(error)}` : "?updated=1"}`));
}

const DATE_RX = /^\d{4}-\d{2}-\d{2}$/;

export async function saveJob(form: FormData): Promise<void> {
  const db = await createStaffClient();
  const id = val(form, "id");
  const title = val(form, "title");
  const description = val(form, "description");
  const status = val(form, "status") || "draft";
  const revision = Number(val(form, "revision"));
  const applyBy = val(form, "apply_by");

  if (title.length < 3 || title.length > 200 || description.length < 10 || description.length > 8000) {
    return await finish("invalid");
  }
  if (id && !Number.isSafeInteger(revision)) return await finish("invalid");
  if (applyBy && !DATE_RX.test(applyBy)) return await finish("invalid");
  if (status === "open" && applyBy && new Date(`${applyBy}T23:59:59Z`).getTime() < Date.now()) {
    return await finish("deadline-past");
  }

  const { error } = await db.rpc("job_save", {
    p_id: id ? id : null,
    p_expected_revision: id ? revision : null,
    p_title: title,
    p_department: val(form, "department") || null,
    p_location: val(form, "location") || null,
    p_employment_type: val(form, "employment_type") || "full-time",
    p_description: description,
    p_requirements: val(form, "requirements") || null,
    p_apply_by: applyBy || null,
    p_status: status,
  });
  if (error) return await finish(error.message === "job_revision_conflict" ? "conflict" : "save-failed");
  return await finish();
}

export async function setJobStatus(form: FormData): Promise<void> {
  const db = await createStaffClient();
  const id = val(form, "id");
  const status = val(form, "status");
  const revision = Number(val(form, "revision"));

  if (!/^[0-9a-f-]{36}$/i.test(id) || !["draft", "open", "closed"].includes(status) || !Number.isSafeInteger(revision)) {
    return await finish("invalid");
  }
  const { error } = await db.rpc("job_save", {
    p_id: id,
    p_expected_revision: revision,
    p_title: val(form, "title"),
    p_department: val(form, "department") || null,
    p_location: val(form, "location") || null,
    p_employment_type: val(form, "employment_type") || "full-time",
    p_description: val(form, "description"),
    p_requirements: val(form, "requirements") || null,
    p_apply_by: val(form, "apply_by") || null,
    p_status: status,
  });
  if (error) return await finish(error.message === "job_revision_conflict" ? "conflict" : "status-failed");
  return await finish();
}

export async function decideApplication(form: FormData): Promise<void> {
  const db = await createStaffClient();
  const applicationId = val(form, "application_id");
  const status = val(form, "status");
  const note = val(form, "note");

  if (!/^[0-9a-f-]{36}$/i.test(applicationId) || !["received", "reviewing", "shortlisted", "accepted", "rejected"].includes(status)) {
    return await finish("invalid");
  }
  const { error } = await db.rpc("job_application_decide", {
    p_application_id: applicationId,
    p_status: status,
    p_note: note || null,
  });
  if (error) return await finish(error.message === "decision_note_required" ? "decision-note-required" : "decision-failed");
  return await finish();
}
