import { createClient } from "@supabase/supabase-js";
import { formAdminClient, formRateAllowance, formRateMessage } from "../../../../../lib/form-server";
import { storeLogoDataUrl } from "../../../../../lib/media-r2";
import { publicConfig } from "../../../../../lib/supabase";
import { timedGlobal } from "../../../../../lib/timed-fetch";

export const runtime = "nodejs";

/**
 * One product photo per request for a business's store (the app compresses
 * each to ~200–600 KB). Only the signed-in owner of a published business that
 * has opened a store may upload. The image is re-encoded and stored under
 * media/store/…; the app then saves the key on the product through
 * store_product_save, which only accepts keys under that prefix.
 * JPEG, PNG or WebP up to 5 MB.
 */
const MAX_BYTES = 7 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_STORE = { "cache-control": "no-store" };

function reply(status: number, body: Record<string, unknown>) {
  return Response.json(body, { status, headers: NO_STORE });
}

async function memberOf(request: Request): Promise<string | null> {
  const match = /^Bearer\s+(.+)$/i.exec((request.headers.get("authorization") ?? "").trim());
  const jwt = match?.[1]?.trim();
  if (!jwt || jwt.length < 20) return null;
  try {
    const { url, key } = publicConfig();
    const db = createClient(url, key, { global: timedGlobal({ Authorization: `Bearer ${jwt}` }), auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const { data } = await db.auth.getUser(jwt);
    return data.user?.id ?? null;
  } catch {
    return null;
  }
}

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > MAX_BYTES) return null;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BYTES) return null;
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function POST(request: Request): Promise<Response> {
  const body = await readBody(request);
  if (!body) return reply(413, { ok: false, error: "That photo is too large. Choose one under 5 MB." });
  const data = typeof body.data === "string" ? body.data : "";
  if (!/^data:image\/(jpeg|png|webp);base64,/.test(data)) return reply(415, { ok: false, error: "Use a JPG, PNG or WebP photo." });
  const businessId = typeof body.businessId === "string" && UUID.test(body.businessId) ? body.businessId.toLowerCase() : null;
  if (!businessId) return reply(400, { ok: false, error: "Invalid request." });
  const member = await memberOf(request);
  if (!member) return reply(401, { ok: false, error: "Sign in again to add photos." });
  let business: { id: string; name: string } | null = null;
  try {
    const db = formAdminClient();
    const { data: row } = await db.from("businesses").select("id,name,status,owner_user_id,deleted_at").eq("id", businessId).maybeSingle();
    if (!row || row.deleted_at || row.owner_user_id !== member) return reply(403, { ok: false, error: "You can only add photos to your own store." });
    if (row.status !== "published") return reply(409, { ok: false, error: "Your listing must be live before you open a store." });
    const { data: store } = await db.from("stores").select("business_id,status").eq("business_id", businessId).maybeSingle();
    if (!store) return reply(409, { ok: false, error: "Open your store first." });
    if (store.status === "suspended") return reply(403, { ok: false, error: "This store is suspended. Contact the EPE LAWA team." });
    business = { id: String(row.id), name: String(row.name) };
  } catch {
    return reply(503, { ok: false, error: "Photos can't be saved right now. Please try again shortly." });
  }
  if (!(await formRateAllowance("image_upload", 40))) return reply(429, { ok: false, error: await formRateMessage() });
  const stored = await storeLogoDataUrl(data, business.name, `media/store/${business.id.slice(0, 8)}`);
  if ("error" in stored) {
    const message = stored.error === "too_large" ? "That photo is larger than 5 MB." : stored.error === "format" ? "That photo could not be read. Use a JPG, PNG or WebP." : "Photo storage is unavailable right now. Please try again shortly.";
    return reply(stored.error === "too_large" ? 413 : stored.error === "format" ? 415 : 503, { ok: false, error: message });
  }
  return reply(200, { ok: true, key: stored.key });
}
