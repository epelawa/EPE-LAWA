"use server";
import "server-only";
import { refreshPublic } from "../../../lib/public-refresh";
import { adminRedirect as redirect } from "../../../lib/admin-redirect";
import { adminHref } from "../../../lib/admin-path";
import { createStaffClient } from "../../../lib/supabase";
import { runDanger, type DangerAction } from "../../../lib/danger";

const ACTIONS: DangerAction[] = ["files", "backups", "news", "data", "metrics"];

/** One server action for the four buttons; the result comes back as a short sentence. */
export async function runDangerAction(form: FormData) {
  const action = String(form.get("action") ?? "") as DangerAction;
  if (!ACTIONS.includes(action)) return await redirect(adminHref("/danger"));
  let outcome: { ok: boolean; message: string };
  try {
    outcome = await runDanger(await createStaffClient(), action, form.get("confirm"));
  } catch {
    outcome = { ok: false, message: "Something went wrong on the server. Nothing more was changed. Try again in a moment." };
  }
  // Removing stories or data changes public pages everywhere.
  if (outcome.ok && (action === "news" || action === "data" || action === "files" || action === "metrics")) refreshPublic("everything");
  const query = new URLSearchParams({ done: action, ok: outcome.ok ? "1" : "0", note: outcome.message.slice(0, 400) });
  return await redirect(adminHref(`/danger?${query.toString()}`));
}
