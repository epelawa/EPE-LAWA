import { submitBusiness } from "../../../../business-directory/submit/actions";

export const runtime = "nodejs";

/**
 * "Add your business" from the mobile app. The listing goes through exactly the
 * same server action as the website form (validation, logo storage in R2,
 * per-network rate limit, status "submitted" for staff review, staff notice and
 * acknowledgement email). Signed-in members send their access token as a bearer
 * JWT so the listing is linked to their account; guests give a name and email.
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
  return reply(result.status === "success" ? 200 : 422, { ok: result.status === "success", message: result.message });
}
