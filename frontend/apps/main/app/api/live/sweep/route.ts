import { NextResponse } from "next/server";
import { formAdminClient } from "../../../../lib/form-server";
import { cronRequestAuthorized } from "../../../../lib/cron-token";
import { setInputEnabled } from "../../../../../admin/lib/cloudflare-stream";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const NO_STORE = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" } as const;

type Row = { id: string; cf_input_uid: string; ingest_off_attempts: number | null };
type Db = ReturnType<typeof formAdminClient>;

/** true = a show that is not over uses the input; null = could not tell (treat as unsafe). */
async function inputInUse(db: Db, uid: string): Promise<boolean | null> {
  const { count, error } = await db
    .from("live_broadcasts")
    .select("id", { count: "exact", head: true })
    .eq("cf_input_uid", uid)
    .neq("status", "ended");
  if (error || count === null) return null;
  return count > 0;
}

/** Wait before the next try: 1, 2, 4 … minutes, at most an hour. Shutdowns are retried until they work. */
function nextTry(attempts: number): string {
  const minutes = Math.min(60, 2 ** Math.min(attempts, 6));
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

/**
 * Live time limit, server side. The database's pg_cron job ends overdue shows every
 * minute and, when an ended show may still have its Cloudflare input on, posts a
 * single-use code here. This switches those inputs off so a camera left running stops
 * sending. An input that a newer show is using is left alone, and a failed shutdown is
 * tried again later (never given up on).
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

  const now = new Date().toISOString();
  const { data, error } = await db
    .from("live_broadcasts")
    .select("id,cf_input_uid,ingest_off_attempts")
    .eq("status", "ended")
    .not("cf_input_uid", "is", null)
    .is("ingest_off_at", null)
    .or(`ingest_off_next_at.is.null,ingest_off_next_at.lte.${now}`)
    .order("ended_at", { ascending: false })
    .limit(20);
  if (error) return NextResponse.json({ ok: false }, { status: 500, headers: NO_STORE });

  let switchedOff = 0;
  let skipped = 0;
  let failed = 0;
  const handled = (id: string) => db.from("live_broadcasts").update({ ingest_off_at: new Date().toISOString() }).eq("id", id);
  const retryLater = (row: Row) => {
    const attempts = (row.ingest_off_attempts ?? 0) + 1;
    failed += 1;
    return db.from("live_broadcasts").update({ ingest_off_attempts: attempts, ingest_off_next_at: nextTry(attempts) }).eq("id", row.id);
  };
  for (const row of (data ?? []) as Row[]) {
    const before = await inputInUse(db, row.cf_input_uid);
    if (before === null) {
      await retryLater(row);
      continue;
    }
    if (before) {
      // A newer show owns this input now; it must keep working. After an earlier try
      // (which may have switched it off and failed to switch it back on), make sure it is on.
      if ((row.ingest_off_attempts ?? 0) > 0 && !(await setInputEnabled(row.cf_input_uid, true))) {
        await retryLater(row);
        continue;
      }
      skipped += 1;
      await handled(row.id);
      continue;
    }
    if (!(await setInputEnabled(row.cf_input_uid, false))) {
      await retryLater(row);
      continue;
    }
    // A new show may have taken the input while it was being switched off: give it back.
    // If that cannot be checked, switch it back on to be safe and look again later.
    const after = await inputInUse(db, row.cf_input_uid);
    if (after !== false) {
      const restored = await setInputEnabled(row.cf_input_uid, true);
      if (after === true && restored) {
        skipped += 1;
        await handled(row.id);
      } else {
        await retryLater(row);
      }
      continue;
    }
    switchedOff += 1;
    await handled(row.id);
  }
  return NextResponse.json({ ok: true, switchedOff, skipped, failed }, { headers: NO_STORE });
}
