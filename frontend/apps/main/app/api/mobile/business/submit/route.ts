import { submitBusiness } from "../../../../business-directory/submit/actions";
import { formAdminClient } from "../../../../../lib/form-server";
import { listingUploadToken, parsePlanChoice, parsePoint } from "../../../../../lib/listing-upload";

export const runtime = "nodejs";

/**
 * "Add your business" from the mobile app. The listing goes through exactly the
 * same server action as the website form (validation, logo storage in R2,
 * per-network rate limit, status "submitted" for staff review, staff notice and
 * acknowledgement email). Signed-in members send their access token as a bearer
 * JWT so the listing is linked to their account; guests give a name and email.
 *
 * The app also sends the chosen listing plan (duration, promo code, start) and
 * an optional map pin. The order is priced by the database (listing_quote) at
 * this moment, so later price changes never touch it, and the reply carries the
 * order reference plus a short-lived token for uploading the photos one by one
 * (/api/mobile/business/photo).
 */
const MAX_BYTES = 7 * 1024 * 1024; // logo data URL (≤5 MB image) + fields
const NO_STORE = { "cache-control": "no-store" };
const FIELDS = ["name", "category_id", "description", "area", "address", "landmark", "phone", "whatsapp", "email", "website", "submitter_name", "submitter_email"] as const;

function reply(status: number, body: Record<string, unknown>) {
  return Response.json(body, { status, headers: NO_STORE });
}

export async function POST(request: Request): Promise<Response> {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > MAX_BYTES) return reply(413, { ok: false, error: "That logo is too large. Choose a smaller image." });
  let body: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BYTES) return reply(413, { ok: false, error: "That logo is too large. Choose a smaller image." });
    body = JSON.parse(raw) as Record<string, unknown>;
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("shape");
  } catch {
    return reply(400, { ok: false, error: "The listing could not be read. Please try again." });
  }

  const form = new FormData();
  for (const key of FIELDS) {
    const value = body[key];
    if (typeof value === "string") form.set(key, value);
  }
  if (typeof body.logo === "string" && body.logo.startsWith("data:image/")) form.set("logo_data", body.logo);
  if (body.hours && typeof body.hours === "object" && !Array.isArray(body.hours)) form.set("hours_json", JSON.stringify(body.hours));
  const match = /^Bearer\s+(.+)$/i.exec((request.headers.get("authorization") ?? "").trim());
  const token = match?.[1]?.trim();
  if (token && token.length > 20) form.set("app_access_token", token);

  const result = await submitBusiness({ status: "idle", message: "" }, form);
  if (result.status !== "success") return reply(422, { ok: false, message: result.message });
  const id = result.id ?? null;
  let order: { id: string; reference: string; total_kobo: number; status: string } | null = null;
  if (id) {
    try {
      const db = formAdminClient();
      const point = parsePoint(body.point);
      if (point) await db.from("businesses").update({ latitude: point.lat, longitude: point.lng }).eq("id", id);
      const plan = parsePlanChoice(body.plan) ?? { planId: null, addons: [], promo: null, custom: "No plan chosen in the app; please agree one with me.", startMode: "on_approval" as const, startAt: null };
      const created = await db.rpc("listing_order_create", {
        p_business_id: id, p_plan_id: plan.planId, p_addons: plan.addons, p_promo: plan.promo, p_custom: plan.custom,
        p_start_mode: plan.startMode, p_start_at: plan.startAt, p_kind: "new",
      });
      if (!created.error && created.data && typeof created.data === "object") order = created.data as typeof order;
      else console.error("listing order not created", { code: created.error?.code });
    } catch {
      console.error("listing order not created");
    }
  }
  return reply(200, { ok: true, message: result.message, id, order, uploadToken: id ? listingUploadToken(id) : null });
}
