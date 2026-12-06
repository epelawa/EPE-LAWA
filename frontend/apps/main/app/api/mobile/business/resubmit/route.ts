import { createClient } from "@supabase/supabase-js";
import { publicConfig } from "../../../../../lib/supabase";
import { formRateAllowance } from "../../../../../lib/form-server";
import { readResubmit, resubmitBusiness } from "../../../../../lib/business-resubmit";
import { timedGlobal } from "../../../../../lib/timed-fetch";

export const runtime = "nodejs";

/**
 * "Edit and send again" for a declined listing, from the app. Same checks and
 * database function as the website's Your businesses page, run with the
 * member's own session (bearer JWT), so only the owner can resubmit.
 */
const NO_STORE = { "cache-control": "no-store" };
function reply(status: number, body: Record<string, unknown>) {
  return Response.json(body, { status, headers: NO_STORE });
}

export async function POST(request: Request): Promise<Response> {
  const match = /^Bearer\s+(.+)$/i.exec((request.headers.get("authorization") ?? "").trim());
  const jwt = match?.[1]?.trim();
  if (!jwt || jwt.length < 20) return reply(401, { ok: false, message: "Sign in to change your listing." });
  let body: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 20_000) return reply(413, { ok: false, message: "That listing is too long." });
    body = JSON.parse(raw) as Record<string, unknown>;
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("shape");
  } catch {
    return reply(400, { ok: false, message: "The listing could not be read." });
  }
  const { url, key } = publicConfig();
  const db = createClient(url, key, {
    global: timedGlobal({ Authorization: `Bearer ${jwt}` }),
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await db.auth.getUser(jwt);
  if (error || !data.user) return reply(401, { ok: false, message: "Your session ended. Sign in again." });
  const parsed = readResubmit((name) => body[name]);
  if (!parsed.ok) return reply(400, { ok: false, message: parsed.message });
  if (!(await formRateAllowance("business_submit"))) return reply(429, { ok: false, message: "Too many submissions from this network this hour. Please wait a while and try again." });
  const result = await resubmitBusiness(db, parsed.value);
  return reply(result.ok ? 200 : 422, result);
}
