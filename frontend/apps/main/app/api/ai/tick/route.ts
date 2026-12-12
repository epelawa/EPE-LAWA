import { after, NextResponse } from "next/server";
import { formAdminClient } from "../../../../lib/form-server";
import { cronRequestAuthorized } from "../../../../lib/cron-token";
import { runAutopilotPass } from "../../../../lib/ai/runner";
import { correlationId, perfLog } from "../../../../lib/perf-log";

export const dynamic = "force-dynamic";
// Fluid compute: up to 300 s; the pass itself stops at 280 s.
export const maxDuration = 300;

/**
 * Autopilot heartbeat. The database's pg_cron job posts a single-use nonce here
 * every five minutes while autopilot is on (no shared secret needed); an
 * external cron service may instead send the Cron page token. The pass runs
 * after the response so the caller never waits.
 */
export async function POST(request: Request) {
  let authorized = cronRequestAuthorized(request.headers);
  if (!authorized) {
    const body = (await request.json().catch(() => null)) as { nonce?: unknown } | null;
    const nonce = typeof body?.nonce === "string" ? body.nonce : "";
    if (/^[a-f0-9]{64}$/.test(nonce)) {
      try {
        const { data } = await formAdminClient().rpc("ai_tick_consume", { p_nonce: nonce });
        authorized = data === true;
      } catch {
        authorized = false;
      }
    }
  }
  if (!authorized) return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: { "cache-control": "no-store" } });
  const cid = correlationId(request.headers);
  after(async () => {
    const started = performance.now();
    try {
      const pass = await runAutopilotPass({ trigger: "schedule" });
      // How much of the 15-minute heartbeat is idle (no job ran) vs real work.
      perfLog({ route: "/api/ai/tick", op: "pass", ms: performance.now() - started, outcome: pass.ran.length ? "ok" : "skipped", category: pass.ran.length ? `jobs_${Math.min(pass.ran.length, 9)}` : "idle", cid });
    } catch (error) {
      perfLog({ route: "/api/ai/tick", op: "pass", ms: performance.now() - started, outcome: "error", category: "exception", cid });
      console.error("ai autopilot pass failed", { message: error instanceof Error ? error.message : "unknown" });
    }
  });
  return NextResponse.json({ accepted: true }, { status: 202, headers: { "cache-control": "no-store" } });
}
