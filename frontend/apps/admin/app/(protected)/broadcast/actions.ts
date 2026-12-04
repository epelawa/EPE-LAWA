"use server";
import "server-only";
import { revalidatePath } from "next/cache";
import { adminRedirect as redirect } from "../../../lib/admin-redirect";
import { adminHref } from "../../../lib/admin-path";
import { createStaffClient } from "../../../lib/supabase";
import { cronDatabase } from "../../../../main/lib/cron-database";
import { fanoutPush } from "../../../../main/lib/push-fanout";
import { storeLogoDataUrl } from "../../../../main/lib/media-r2";
import { publicMediaUrl } from "../../../../main/lib/media";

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

  const authorized = await db.rpc("staff_roles_authorized");
  if (authorized.error || authorized.data !== true) return await redirect(adminHref("/broadcast?status=error&reason=forbidden"));

  const link = cleanLink(String(form.get("url") ?? ""));
  let image: string | undefined;
  let imageFailed = false;
  const imageData = form.get("image_data");
  if (push && typeof imageData === "string" && imageData.trim()) {
    const stored = await storeLogoDataUrl(imageData, "broadcast", "media/broadcast");
    if ("key" in stored) image = publicMediaUrl(stored.key) ?? undefined;
    if (!image) imageFailed = true;
  }

  let members = -1;
  if (inApp) {
    const { data, error } = await db.rpc("admin_member_message", { p_user_id: null, p_title: title, p_body: body });
    if (error) throw new Error("Broadcast failed; no messages were sent. Check database availability and the 10,000 recipient limit.");
    members = typeof data === "number" ? data : 0;
  }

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
  if (imageFailed) params.set("image", "failed");
  return await redirect(adminHref(`/broadcast?${params.toString()}`));
}
