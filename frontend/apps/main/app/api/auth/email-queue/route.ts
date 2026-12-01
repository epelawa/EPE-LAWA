import { NextResponse } from "next/server";
import { formAdminClient } from "../../../../lib/form-server";
import { cronRequestAuthorized } from "../../../../lib/cron-token";
import { flushAuthEmailQueue } from "../../../../lib/auth-email/queue";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const NO_STORE = { "cache-control": "no-store" } as const;

/**
 * Overnight send of the auth email queue. pg_cron posts a single-use nonce at
 * 00:00 Lagos time (job epe-auth-email-queue); an external scheduler may send
 * the Cron page token instead. Returns counts only, never an address.
 */
export async function POST(request: Request) {
  let authorized = cronRequestAuthorized(request.headers);
  if (!authorized) {
    const body = (await request.json().catch(() => null)) as { nonce?: unknown } | null;
    const nonce = typeof body?.nonce === "string" ? body.nonce : "";
    if (/^[a-f0-9]{64}$/.test(nonce)) {
      try {
        const { data } = await formAdminClient().rpc("auth_email_flush_consume", { p_nonce: nonce });
        authorized = data === true;
      } catch {
        authorized = false;
      }
    }
  }
  if (!authorized) return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });
  try {
    const summary = await flushAuthEmailQueue(formAdminClient(), { limit: 150, deadline: Date.now() + 270_000 });
    return NextResponse.json(summary, { headers: NO_STORE });
  } catch (error) {
    console.error("auth email queue flush failed", { message: error instanceof Error ? error.message : "unknown" });
    return NextResponse.json({ error: "unavailable" }, { status: 503, headers: NO_STORE });
  }
}
