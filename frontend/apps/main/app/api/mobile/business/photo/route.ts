import { createClient } from "@supabase/supabase-js";
import { formAdminClient, formRateAllowance, formRateMessage } from "../../../../../lib/form-server";
import { listingUploadTokenValid } from "../../../../../lib/listing-upload";
import { storeLogoDataUrl } from "../../../../../lib/media-r2";
import { publicConfig } from "../../../../../lib/supabase";
import { timedGlobal } from "../../../../../lib/timed-fetch";

export const runtime = "nodejs";

/**
 * One listing photo per request (the app compresses each to ~200–600 KB).
 * Allowed with the short-lived token from the submit reply, or with the
 * owner's own session while the listing is not yet live (submitted, in review,
 * or sent back for changes). Photos start as "pending" until staff approve them;
 * at most 10 per listing. JPEG, PNG or WebP up to 5 MB, re-encoded to WebP.
 */
const MAX_BYTES = 7 * 1024 * 1024;
const MAX_PHOTOS = 10;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_STORE = { "cache-control": "no-store" };
const OPEN_STATUSES = new Set(["submitted", "reviewing", "rejected"]);

function reply(status: number, body: Record<string, unknown>) {
  return Response.json(body, { status, headers: NO_STORE });
}

async function ownerOf(request: Request): Promise<string | null> {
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

type Authorised =
  | { error: Response }
  | { db: ReturnType<typeof formAdminClient>; business: { id: string; name: string; status: string } };

async function authorised(request: Request, body: Record<string, unknown>): Promise<Authorised> {
  const businessId = typeof body.businessId === "string" && UUID.test(body.businessId) ? body.businessId : null;
  if (!businessId) return { error: reply(400, { ok: false, error: "Invalid request." }) };
  const db = formAdminClient();
  const { data: business } = await db.from("businesses").select("id,name,status,owner_user_id,deleted_at").eq("id", businessId).maybeSingle();
  if (!business || business.deleted_at) return { error: reply(404, { ok: false, error: "That listing was not found." }) };
  const tokenOk = listingUploadTokenValid(businessId, body.token);
  const owner = tokenOk ? null : await ownerOf(request);
  if (!tokenOk && (!owner || owner !== business.owner_user_id)) return { error: reply(403, { ok: false, error: "You can't change the photos of this listing." }) };
  if (!OPEN_STATUSES.has(String(business.status))) return { error: reply(409, { ok: false, error: "Photos of a live listing are managed by the EPE LAWA team. Contact the admin to change them." }) };
  return { db, business: business as { id: string; name: string; status: string } };
}

export async function POST(request: Request): Promise<Response> {
  const body = await readBody(request);
  if (!body) return reply(413, { ok: false, error: "That photo is too large. Choose one under 5 MB." });
  const data = typeof body.data === "string" ? body.data : "";
  if (!/^data:image\/(jpeg|png|webp);base64,/.test(data)) return reply(415, { ok: false, error: "Use a JPG, PNG or WebP photo." });
  let auth: Authorised;
  try {
    auth = await authorised(request, body);
  } catch {
    return reply(503, { ok: false, error: "Photos can't be saved right now. Please try again shortly." });
  }
  if ("error" in auth) return auth.error;
  const { db, business } = auth;
  if (!(await formRateAllowance("image_upload", 40))) return reply(429, { ok: false, error: await formRateMessage() });
  const { count } = await db.from("business_photos").select("id", { count: "exact", head: true }).eq("business_id", business.id).neq("status", "rejected");
  if ((count ?? 0) >= MAX_PHOTOS) return reply(409, { ok: false, error: "A listing can have up to 10 photos." });
  const stored = await storeLogoDataUrl(data, business.name, "media/business/photos");
  if ("error" in stored) {
    const message = stored.error === "too_large" ? "That photo is larger than 5 MB." : stored.error === "format" ? "That photo could not be read. Use a JPG, PNG or WebP." : "Photo storage is unavailable right now. Please try again shortly.";
    return reply(stored.error === "too_large" ? 413 : stored.error === "format" ? 415 : 503, { ok: false, error: message });
  }
  const sort = typeof body.sort === "number" && Number.isInteger(body.sort) ? Math.max(0, Math.min(99, body.sort)) : (count ?? 0);
  const cover = body.cover === true;
  if (cover) await db.from("business_photos").update({ is_cover: false }).eq("business_id", business.id).eq("is_cover", true);
  const alt = `Photo ${sort + 1} of ${business.name}`.slice(0, 300);
  const inserted = await db.from("business_photos").insert({ business_id: business.id, image_key: stored.key, sort_order: sort, alt_text: alt, status: "pending", is_cover: cover }).select("id").single();
  if (inserted.error) return reply(503, { ok: false, error: "The photo could not be attached. Please try again." });
  return reply(200, { ok: true, id: inserted.data.id, key: stored.key });
}

export async function DELETE(request: Request): Promise<Response> {
  const body = await readBody(request);
  if (!body) return reply(400, { ok: false, error: "Invalid request." });
  const photoId = typeof body.photoId === "string" && UUID.test(body.photoId) ? body.photoId : null;
  if (!photoId) return reply(400, { ok: false, error: "Invalid request." });
  let auth: Authorised;
  try {
    auth = await authorised(request, body);
  } catch {
    return reply(503, { ok: false, error: "Photos can't be changed right now." });
  }
  if ("error" in auth) return auth.error;
  const { error } = await auth.db.from("business_photos").delete().eq("id", photoId).eq("business_id", auth.business.id).neq("status", "approved");
  return error ? reply(503, { ok: false, error: "The photo could not be removed." }) : reply(200, { ok: true });
}
