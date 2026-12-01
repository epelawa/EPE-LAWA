import { timingSafeEqual, createHash } from "node:crypto";
import { senderFrom, deliverResendMessage, MailDeliveryError, outgoingMailConfig } from "../../../../lib/auth-mail-hook";
import { formAdminClient } from "../../../../lib/form-server";

/**
 * Email health check for the owner (turn 28). Answers "can EPE LAWA send
 * email right now, and if not, why?" without exposing any secret.
 *
 * - Off unless EMAIL_HEALTH_TOKEN is set; wrong or missing token → 404.
 * - Reports whether the Resend key and sender are configured (never the key),
 *   the sending domains Resend knows and their verification status, and the
 *   last auth email outcomes (event names only, no addresses).
 * - `?send=1` sends one test message to Resend's sink address
 *   delivered@resend.dev (it never reaches a real inbox).
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" } as const;

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

function authorised(token: string | null): boolean {
  const expected = process.env.EMAIL_HEALTH_TOKEN?.trim();
  if (!expected || expected.length < 24 || !token) return false;
  return timingSafeEqual(digest(token), digest(expected));
}

function failure(error: unknown) {
  return error instanceof MailDeliveryError
    ? { ok: false, stage: error.stage, status: error.status, code: error.code, detail: error.detail }
    : { ok: false, stage: "unknown", status: 0, code: "unknown", detail: "" };
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  if (!authorised(url.searchParams.get("token"))) return new Response("Not found", { status: 404, headers: HEADERS });

  const fromEnv = process.env.AUTH_EMAIL_FROM?.trim();
  const config = { resendKeyPresent: Boolean(process.env.RESEND_API_KEY?.trim()), sender: senderFrom(fromEnv), senderSource: !fromEnv ? "default" : fromEnv.includes("@") ? "AUTH_EMAIL_FROM" : "AUTH_EMAIL_FROM name + hello@epelawa.com" };

  let mail: ReturnType<typeof outgoingMailConfig> | null = null;
  let configError: ReturnType<typeof failure> | null = null;
  try { mail = outgoingMailConfig(process.env); } catch (error) { configError = failure(error); }

  let domains: unknown = null;
  if (mail) {
    try {
      const response = await fetch("https://api.resend.com/domains", { headers: { Authorization: `Bearer ${mail.apiKey}` }, signal: AbortSignal.timeout(8000) });
      const body = (await response.json().catch(() => null)) as { data?: { name?: unknown; status?: unknown; region?: unknown }[]; name?: unknown; message?: unknown } | null;
      domains = response.ok
        ? (body?.data ?? []).map((row) => ({ name: row.name, status: row.status, region: row.region }))
        : { status: response.status, code: body?.name ?? "http_error", detail: typeof body?.message === "string" ? body.message.slice(0, 240) : "" };
    } catch {
      domains = { status: 0, code: "network_error" };
    }
  }

  let testSend: unknown = null;
  if (mail && url.searchParams.get("send") === "1") {
    try {
      const sent = await deliverResendMessage({
        to: "delivered@resend.dev",
        subject: "EPE LAWA email health check",
        text: "Test message from the EPE LAWA email health check.",
        html: "<p>Test message from the EPE LAWA email health check.</p>",
        idempotencyKey: `health/${Date.now()}`,
      }, mail);
      testSend = { ok: true, id: sent.id };
    } catch (error) {
      testSend = failure(error);
    }
  }

  let recent: unknown = null;
  try {
    const { data } = await formAdminClient().from("auth_email_events").select("event,purpose,created_at").order("created_at", { ascending: false }).limit(15);
    recent = data ?? [];
  } catch {
    recent = "unavailable";
  }

  return Response.json({ checkedAt: new Date().toISOString(), config, configError, domains, testSend, recent }, { headers: HEADERS });
}
