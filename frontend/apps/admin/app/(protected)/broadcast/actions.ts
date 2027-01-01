"use server";
import "server-only";
import { prepareBroadcast } from "../../../lib/broadcast-image";
import { revalidatePath } from "next/cache";
import { adminRedirect as redirect } from "../../../lib/admin-redirect";
import { adminHref } from "../../../lib/admin-path";
import { createStaffClient } from "../../../lib/supabase";
import { cronDatabase } from "../../../../main/lib/cron-database";
import { fanoutPush } from "../../../../main/lib/push-fanout";

/** Optional tap target: a path on epelawa.com (or a full https://epelawa.com link). */
function cleanLink(raw: string): string | undefined {
  const value = raw.trim();
  if (!value) return undefined;
  if (value.startsWith("/") && !value.startsWith("//")) return value.slice(0, 300);
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && (url.hostname === "epelawa.com" || url.hostname === "www.epelawa.com")) return `${url.pathname}${url.search}`.slice(0, 300);
  } catch {
    // not a URL
  }
  return undefined;
}

/**
 * Admin broadcast: in-app notification to every verified member and/or a push
 * alert to every device that allows news alerts (Android app, browsers, FCM),
 * optionally with a picture that shows as the notification's large image.
 */
export async function broadcast(form: FormData) {
  const db = await createStaffClient();
  const title = String(form.get("title") ?? "").trim();
  const body = String(form.get("body") ?? "").trim();
  const inApp = form.get("send_inapp") === "yes";
  const push = form.get("send_push") === "yes";
  if (!title || title.length > 140 || !body || body.length > 1000 || form.get("confirm") !== "yes") throw new Error("Enter a message and confirm the audience.");
  if (!inApp && !push) return await redirect(adminHref("/broadcast?status=error&reason=channel"));

  const authorized = await db.rpc("staff_full_admin");
  if (authorized.error || authorized.data !== true) return await redirect(adminHref("/broadcast?status=error&reason=forbidden"));

  const link = cleanLink(String(form.get("url") ?? ""));
  const { image, members } = await prepareBroadcast(db, {
    title, body, url: link, inApp,
    imageData: typeof form.get("image_data") === "string" ? String(form.get("image_data")).trim() : undefined,
    imageAlt: String(form.get("image_alt") ?? ""),
  });

  let devices = -1;
  if (push) {
    try {
      const outcome = await fanoutPush(cronDatabase(), "news", { title, body, kind: "broadcast", url: link ?? "/", image, tag: `broadcast-${Date.now()}` });
      devices = outcome ? outcome.sent : -2;
    } catch {
      devices = -2;
    }
  }

  revalidatePath("/admin/broadcast");
  revalidatePath("/broadcast");
  const params = new URLSearchParams({ status: "sent" });
  if (members >= 0) params.set("members", String(members));
  if (devices >= 0) params.set("devices", String(devices));
  if (devices === -2) params.set("push", "failed");
  return await redirect(adminHref(`/broadcast?${params.toString()}`));
}
