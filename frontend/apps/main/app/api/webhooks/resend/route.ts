import { NextResponse } from "next/server";
import { formAdminClient } from "../../../../lib/form-server";
import { resendEvent, resendWebhookSecret, verifyResendWebhook } from "../../../../lib/resend-webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 64 * 1024;
const NO_STORE = { "cache-control": "no-store" } as const;

/**
 * Resend → EPE LAWA delivery events (delivered, bounced, complained, delayed)
 * for the admin Emails page. Set up in Resend → Webhooks with the endpoint
 * https://epelawa.com/api/webhooks/resend and RESEND_WEBHOOK_SECRET in Vercel.
 */
export async function POST(request: Request) {
  const secret = resendWebhookSecret();
  if (!secret) return NextResponse.json({ error: "not configured" }, { status: 503, headers: NO_STORE });
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_BYTES) return NextResponse.json({ error: "too large" }, { status: 413, headers: NO_STORE });
  const body = await request.text();
  if (body.length > MAX_BYTES) return NextResponse.json({ error: "too large" }, { status: 413, headers: NO_STORE });
  let payload: unknown;
  try {
    payload = verifyResendWebhook(body, request.headers, secret);
  } catch {
    return NextResponse.json({ error: "invalid signature" }, { status: 401, headers: NO_STORE });
  }
  const tracked = resendEvent(payload);
  if (!tracked) return NextResponse.json({ ok: true, ignored: true }, { headers: NO_STORE });
  const admin = formAdminClient();
  const { data, error } = await admin.rpc("auth_email_provider_event", { p_provider_id: tracked.providerId, p_event: tracked.event });
  // 5xx makes Resend retry later; "unknown" (not an auth email) and "duplicate" are final.
  if (error) return NextResponse.json({ error: "unavailable" }, { status: 503, headers: NO_STORE });
  if (tracked.event === "mail_bounced" || tracked.event === "mail_complained") {
    await admin.rpc("member_communication_suppress", { p_provider_id: tracked.providerId, p_event: tracked.event }).then(() => undefined, () => undefined);
  }
  return NextResponse.json({ ok: true, result: typeof data === "string" ? data : null }, { headers: NO_STORE });
}
