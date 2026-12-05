import { NextResponse } from "next/server";
import { formAdminClient } from "../../../../lib/form-server";
import { cronRequestAuthorized } from "../../../../lib/cron-token";
import { setInputEnabled } from "../../../../../admin/lib/cloudflare-stream";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const NO_STORE = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" } as const;

type Row = { id: string; cf_input_uid: string };

/**
 * Live time limit, server side. The database's pg_cron job ends overdue shows every
 * minute and, when an ended show may still have its Cloudflare input on, posts a
 * single-use code here. This switches those inputs off so a camera left running stops
 * sending. An input that a newer show is using is left alone.
 */
export async function POST(request: Request) {
  let authorized = cronRequestAuthorized(request.headers);
  const db = formAdminClient();
  if (!authorized) {
    const body = (await request.json().catch(() => null)) as { nonce?: unknown } | null;
    const nonce = typeof body?.nonce === "string" ? body.nonce : "";
    if (/^[a-f0-9]{64}$/.test(nonce)) {
      const { data } = await db.rpc("live_sweep_consume", { p_nonce: nonce }).then((r) => r, () => ({ data: false }));
      authorized = data === true;
    }
  }
  if (!authorized) return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });

  // Makes sure nothing overdue is still marked live, even when called by an outside cron.
  await db.rpc("live_end_overdue").then(() => undefined, () => undefined);

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await db
    .from("live_broadcasts")
    .select("id,cf_input_uid")
    .eq("status", "ended")
    .not("cf_input_uid", "is", null)
    .is("ingest_off_at", null)
    .gt("ended_at", since)
    .limit(20);
  if (error) return NextResponse.json({ ok: false }, { status: 500, headers: NO_STORE });

  let switchedOff = 0;
  let skipped = 0;
  let failed = 0;
  for (const row of (data ?? []) as Row[]) {
    const { count } = await db
      .from("live_broadcasts")
      .select("id", { count: "exact", head: true })
      .eq("cf_input_uid", row.cf_input_uid)
      .neq("status", "ended");
    if ((count ?? 0) > 0) {
      // A newer show owns this input now; it must keep working.
      skipped += 1;
    } else if (await setInputEnabled(row.cf_input_uid, false)) {
      switchedOff += 1;
    } else {
      failed += 1;
      continue;
    }
    await db.from("live_broadcasts").update({ ingest_off_at: new Date().toISOString() }).eq("id", row.id);
  }
  return NextResponse.json({ ok: true, switchedOff, skipped, failed }, { headers: NO_STORE });
}
