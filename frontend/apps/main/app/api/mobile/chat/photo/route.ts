import { createClient } from "@supabase/supabase-js";
import { formRateAllowance, formRateMessage } from "../../../../../lib/form-server";
import { storeLogoDataUrl } from "../../../../../lib/media-r2";
import { publicConfig } from "../../../../../lib/supabase";
import { timedGlobal } from "../../../../../lib/timed-fetch";

export const runtime = "nodejs";

/**
 * A group or channel photo for Square chats. Signed-in members only; one
 * compressed image per request, stored under media/chat-groups/ and then
 * referenced by chat_group_create / chat_group_update (photo_key under media/).
 *
 */
const MAX_BYTES = 7 * 1024 * 1024;
const NO_STORE = { "cache-control": "no-store" };

function reply(status: number, body: Record<string, unknown>) {
  return Response.json(body, { status, headers: NO_STORE });
}

export async function POST(request: Request): Promise<Response> {
  const match = /^Bearer\s+(.+)$/i.exec((request.headers.get("authorization") ?? "").trim());
  const jwt = match?.[1]?.trim();
  if (!jwt || jwt.length < 20) return reply(401, { ok: false, error: "Sign in to set a group photo." });
  try {
    const { url, key } = publicConfig();
    const db = createClient(url, key, { global: timedGlobal({ Authorization: `Bearer ${jwt}` }), auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const { data } = await db.auth.getUser(jwt);
    if (!data.user) return reply(401, { ok: false, error: "Sign in to set a group photo." });
  } catch {
    return reply(503, { ok: false, error: "Group photos can't be saved right now." });
  }
  if (Number(request.headers.get("content-length") ?? "0") > MAX_BYTES) return reply(413, { ok: false, error: "That photo is too large." });
  let dataUrl = "";
  try {
    const raw = await request.text();
    if (raw.length > MAX_BYTES) return reply(413, { ok: false, error: "That photo is too large." });
    const body = JSON.parse(raw) as { data?: unknown };
    dataUrl = typeof body.data === "string" ? body.data : "";
  } catch {
    return reply(400, { ok: false, error: "Invalid request." });
  }
  if (!/^data:image\/(jpeg|png|webp);base64,/.test(dataUrl)) return reply(415, { ok: false, error: "Use a JPG, PNG or WebP image." });
  if (!(await formRateAllowance("image_upload", 30))) return reply(429, { ok: false, error: await formRateMessage() });
  const stored = await storeLogoDataUrl(dataUrl, "group", "media/chat-groups");
  if ("error" in stored) return reply(stored.error === "too_large" ? 413 : stored.error === "format" ? 415 : 503, { ok: false, error: stored.error === "too_large" ? "That photo is larger than 5 MB." : "That photo could not be stored. Please try again." });
  return reply(200, { ok: true, key: stored.key });
}
