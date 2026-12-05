"use server";
import "server-only";
import { adminRedirect as redirect } from "../../../lib/admin-redirect";
import { adminHref } from "../../../lib/admin-path";
import { createStaffClient } from "../../../lib/supabase";
import { cronDatabase } from "../../../../main/lib/cron-database";
import { fanoutPush } from "../../../../main/lib/push-fanout";

/** Tell app users and alert subscribers that the website is being worked on. */
async function announceMaintenance(note: string) {
  const extra = note.trim().replace(/\s+/g, " ").slice(0, 160);
  try {
    await fanoutPush(cronDatabase(), "news", {
      title: "EPE LAWA website maintenance",
      body: `We are working on the website right now. The app keeps working as normal.${extra ? ` ${extra}` : ""}`,
      kind: "broadcast",
      url: "/",
      tag: "maintenance",
    });
  } catch { /* the switch itself already succeeded; a failed alert never undoes it */ }
}
export async function setMaintenance(form: FormData) {
  const desired = form.get("enabled"), rawRevision = form.get("revision");
  if (process.env.MAINTENANCE_GATE_ENABLED === "false" || (desired !== "true" && desired !== "false") || typeof rawRevision !== "string" || !/^[1-9]\d{0,14}$/.test(rawRevision)) return await redirect(adminHref("/settings?maintenance=unavailable"));
  let success = false;
  const db = await createStaffClient();
  try {
    const {error} = await db.rpc("maintenance_set", {p_enabled:desired === "true",p_revision:Number(rawRevision)});
    success = !error;
  } catch { /* never disclose provider errors */ }
  if (success && desired === "true") {
    const note = form.get("note");
    await announceMaintenance(typeof note === "string" ? note : "");
  }
  return await redirect(adminHref(`/settings?maintenance=${success ? "saved" : "failed"}`));
}
