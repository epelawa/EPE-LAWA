import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { pushSenderReady, type WebPushPayload } from "../../../../lib/web-push-send";
import { pushCryptoReady } from "../../../../lib/push-crypto";
import { fanoutPushToMember } from "../../../../lib/push-fanout";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Delivers personal pushes (forum replies, mentions, new followers, direct
 * messages) that the database queued in member_push_queue via
 * public.member_notify(). pg_net pings this route right after a row is queued
 * and pg_cron (epe-member-push-tick) re-pings every minute while rows wait.
 *
 * Like /api/push/scheduled, no secret is needed: the route only delivers rows
 * the database itself queued and claims them atomically
 * (member_push_claim, FOR UPDATE SKIP LOCKED), so extra calls send nothing
 * extra. Nothing from the request body is used.
 */

const NO_STORE = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" } as const;
const TIME_BUDGET_MS = 45_000;

function serviceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  const parsed = URL.parse(url);
  if (!parsed || parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
}

type QueuedPush = { id: string; user_id: string; kind: string; title: string; body: string; url: string | null };

export async function POST() {
  if (!pushSenderReady() || !pushCryptoReady()) return NextResponse.json({ state: "not_configured" }, { status: 503, headers: NO_STORE });
  const db = serviceClient();
  if (!db) return NextResponse.json({ state: "unavailable" }, { status: 503, headers: NO_STORE });

  const started = Date.now();
  let delivered = 0;
  let rounds = 0;
  while (Date.now() - started < TIME_BUDGET_MS && rounds < 10) {
    rounds += 1;
    const claimed = await db.rpc("member_push_claim");
    if (claimed.error) {
      console.error("member_push_claim failed", { code: claimed.error.code });
      return NextResponse.json({ state: "unavailable", delivered }, { status: 503, headers: NO_STORE });
    }
    const rows = (claimed.data ?? []) as QueuedPush[];
    if (!rows.length) break;
    for (const row of rows) {
      const payload: WebPushPayload = { title: row.title, body: row.body, kind: row.kind, url: row.url ?? undefined, tag: row.url ?? row.kind };
      const result = await fanoutPushToMember(db, row.user_id, payload).catch(() => null);
      await db.from("member_push_queue").update({ status: result ? "sent" : "failed", finished_at: new Date().toISOString() }).eq("id", row.id);
      if (result) delivered += 1;
    }
  }
  return NextResponse.json({ state: "ok", delivered }, { headers: NO_STORE });
}
