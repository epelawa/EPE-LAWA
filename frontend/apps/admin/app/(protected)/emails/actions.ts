"use server";
import "server-only";
import { revalidatePath } from "next/cache";
import { createStaffClient } from "../../../lib/supabase";
import { adminRedirect as redirect } from "../../../lib/admin-redirect";
import { adminHref } from "../../../lib/admin-path";
import { flushAuthEmailQueue } from "../../../../main/lib/auth-email/queue";

/** Never throws at the page: every outcome comes back as ?status=… */
async function back(query: string): Promise<never> {
  return await redirect(adminHref(`/emails?${query}`)) as never;
}

/**
 * "Send all": the database lets only a primary administrator claim queue rows
 * (auth_email_queue_claim raises email_queue_forbidden for anyone else), so the
 * claimed rows themselves are the authorisation.
 */
export async function sendQueuedEmails(): Promise<void> {
  let query: string;
  try {
    const db = await createStaffClient();
    const summary = await flushAuthEmailQueue(db, { limit: 100, deadline: Date.now() + 45_000 });
    query = new URLSearchParams({ status: "flushed", sent: String(summary.sent), retry: String(summary.retry), skipped: String(summary.cancelled + summary.superseded) }).toString();
  } catch (error) {
    query = `status=${error instanceof Error && error.message === "email_queue_forbidden" ? "denied" : "unavailable"}`;
  }
  revalidatePath("/emails"); revalidatePath("/admin/emails");
  return back(query);
}

export async function retryFailedEmails(): Promise<void> {
  let query: string;
  try {
    const db = await createStaffClient();
    const { data, error } = await db.rpc("auth_email_queue_requeue_failed");
    query = error ? `status=${error.message === "email_queue_forbidden" ? "denied" : "unavailable"}` : `status=requeued&count=${Number(data) || 0}`;
  } catch {
    query = "status=unavailable";
  }
  revalidatePath("/emails"); revalidatePath("/admin/emails");
  return back(query);
}
