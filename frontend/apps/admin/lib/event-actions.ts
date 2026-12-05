"use server";

import { revalidatePath } from "next/cache";
import { refreshPublic } from "./public-refresh";
import { after } from "next/server";
import { adminRedirect as redirect } from "./admin-redirect";
import { adminHref } from "./admin-path";
import { createStaffClient } from "./supabase";
import { pushSenderReady } from "../../main/lib/web-push-send";

async function dispatchApprovedEventPush(supabase: Awaited<ReturnType<typeof createStaffClient>>, id: string): Promise<void> {
  if (!pushSenderReady()) return;
  try {
    const read = await supabase.from("events").select("title,description,venue,starts_at").eq("id", id).eq("status", "published").maybeSingle();
    const event = read.data;
    if (!event || typeof event.title !== "string") return;
    const start = typeof event.starts_at === "string"
      ? new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" }).format(new Date(event.starts_at))
      : "";
    const details = [start, typeof event.venue === "string" ? event.venue : ""].filter(Boolean).join(" · ");
    const response = await fetch(`${(process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://epelawa.com").replace(/\/+$/, "")}/api/push/dispatch`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${process.env.PUSH_DISPATCH_SECRET?.trim() ?? ""}`,
      },
      body: JSON.stringify({
        kind: "event_published",
        title: `New event: ${event.title}`.slice(0, 140),
        body: (details || (typeof event.description === "string" ? event.description : "A community event has been approved and published.")).slice(0, 1000),
        url: "/events",
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) console.error("event push dispatch failed", { status: response.status });
  } catch (error) {
    console.error("event push dispatch unavailable", { message: error instanceof Error ? error.message : "" });
  }
}

/**
 * Publish or reject a community event submission. staff_event_decide checks
 * events.review (or article.publish) server-side and requires a note when
 * rejecting; this action only validates shape and reports the outcome.
 */
export async function decideEvent(data: FormData) {
  const id = String(data.get("event_id") ?? "").trim();
  const decision = String(data.get("decision") ?? "").trim();
  const note = String(data.get("note") ?? "").trim().slice(0, 1000);
  if (!/^[0-9a-f-]{36}$/i.test(id) || !["published", "rejected"].includes(decision)) {
    return await redirect(adminHref("/events?result=invalid"));
  }
  if (decision === "rejected" && note.length < 2) return await redirect(adminHref("/events?result=note"));

  let failed = false;
  try {
    const supabase = await createStaffClient();
    const result = await supabase.rpc("staff_event_decide", { p_event_id: id, p_status: decision, p_note: note || null });
    failed = Boolean(result.error);
    if (decision === "published" && !result.error) after(() => dispatchApprovedEventPush(supabase, id));
    if (result.error) console.error("event review action failed", { code: result.error.code });
  } catch (error) {
    if (error && typeof error === "object" && "digest" in error) throw error;
    failed = true;
    console.error("event review unavailable");
  }
  revalidatePath(adminHref("/events"));
  refreshPublic("events");
  return await redirect(adminHref(`/events?result=${failed ? "stale" : "saved"}`));
}
