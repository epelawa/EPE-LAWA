import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { pushSenderReady, type WebPushPayload } from "../../../../lib/web-push-send";
import { pushCryptoReady } from "../../../../lib/push-crypto";
import { fanoutPushToMember } from "../../../../lib/push-fanout";
import { channelForKind } from "../../../../lib/push-channels";
import { isExpoChannel } from "../../../../lib/expo-push-send";
import { pushOutcome, type PushOutcome } from "../../../../lib/member-push-outcome";
import { DB_JOB_FETCH_TIMEOUT_MS, timedGlobal } from "../../../../lib/timed-fetch";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Delivers personal pushes (chat messages and mentions, new followers,
 * moderation notices) that the database queued in member_push_queue via
 * public.member_notify(). pg_net pings this route right after a row is queued
 * and pg_cron (epe-member-push-tick) re-pings every minute while rows wait.
 *
 * Like /api/push/scheduled, no secret is needed: the route only delivers rows
 * the database itself queued and claims them atomically
 * (member_push_claim, FOR UPDATE SKIP LOCKED), so extra calls send nothing
 * extra. Nothing from the request body is used. Claimed rows that are not
 * finished (a crash or timeout) return to the queue after a 2-minute lease.
 */

const NO_STORE = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" } as const;
/** Stop starting new rows after this; the route may run 60 s and a row can take ~10 s. */
const TIME_BUDGET_MS = 40_000;
/** Small claims, so a slow provider never strands a big batch until the lease ends. */
const CLAIM_SIZE = 5;
function serviceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  const parsed = URL.parse(url);
  if (!parsed || parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: timedGlobal(undefined, DB_JOB_FETCH_TIMEOUT_MS) });
}

type QueuedPush = {
  id: string; user_id: string; kind: string; title: string; body: string; url: string | null; created_at: string;
  /** Chats: the member's tone for that chat, the Reply category and a per-chat thread. */
  channel?: string | null; category?: string | null; thread?: string | null;
};
type Db = NonNullable<ReturnType<typeof serviceClient>>;

const CHAT_KINDS = new Set(["chat_message", "chat_mention"]);

/**
 * Members whose "Chats" switch is off (notification_preferences.push_messages,
 * the switch chat alerts already share). Chat pushes are queued straight by
 * chat_notify, so the check happens here. A failed lookup sends as before.
 */
async function chatPushOff(db: Db, rows: QueuedPush[]): Promise<Set<string>> {
  const users = [...new Set(rows.filter((row) => CHAT_KINDS.has(row.kind)).map((row) => row.user_id))];
  if (!users.length) return new Set();
  const { data, error } = await db.from("notification_preferences").select("user_id").in("user_id", users).eq("push_messages", false);
  if (error || !data) return new Set();
  return new Set((data as { user_id: string }[]).map((row) => row.user_id));
}

/** Writes the final state; retried so a delivered push is not sent again after the lease. */
async function finish(db: Db, id: string, outcome: PushOutcome): Promise<boolean> {
  if (outcome === "retry") return true;
  const change = outcome === "release"
    ? { status: "pending", claimed_at: null }
    : { status: outcome, finished_at: new Date().toISOString() };
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { error } = await db.from("member_push_queue").update(change).eq("id", id).eq("status", "sending");
    if (!error) return true;
    await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
  }
  console.error("member push state not saved", { outcome });
  return false;
}

export async function POST() {
  if (!pushSenderReady() || !pushCryptoReady()) return NextResponse.json({ state: "not_configured" }, { status: 503, headers: NO_STORE });
  const db = serviceClient();
  if (!db) return NextResponse.json({ state: "unavailable" }, { status: 503, headers: NO_STORE });

  const started = Date.now();
  const deadline = started + TIME_BUDGET_MS;
  let delivered = 0;
  let rounds = 0;
  while (Date.now() < deadline && rounds < 20) {
    rounds += 1;
    const claimed = await db.rpc("member_push_claim", { p_limit: CLAIM_SIZE });
    if (claimed.error) {
      console.error("member_push_claim failed", { code: claimed.error.code });
      return NextResponse.json({ state: "unavailable", delivered }, { status: 503, headers: NO_STORE });
    }
    const rows = (claimed.data ?? []) as QueuedPush[];
    if (!rows.length) break;
    const chatsOff = await chatPushOff(db, rows);
    let retrying = 0;
    for (const row of rows) {
      if (Date.now() >= deadline) {
        await finish(db, row.id, "release");
        continue;
      }
      // The member turned chat alerts off in Settings → Notifications ("Chats").
      if (CHAT_KINDS.has(row.kind) && chatsOff.has(row.user_id)) {
        await finish(db, row.id, "skipped");
        continue;
      }
      const payload: WebPushPayload = { title: row.title, body: row.body, kind: row.kind, url: row.url ?? undefined, tag: row.url ?? row.kind };
      const channelId = isExpoChannel(row.channel) ? row.channel : channelForKind(row.kind);
      const options = { channelId, adminAlert: row.kind.startsWith("admin_"), categoryId: row.category ?? undefined, thread: row.thread ?? undefined };
      const result = await fanoutPushToMember(db, row.user_id, payload, { deadline, ...options }).catch(() => null);
      const outcome = pushOutcome(result, row.created_at);
      await finish(db, row.id, outcome);
      if (outcome === "sent") delivered += 1;
      if (outcome === "retry") retrying += 1;
    }
    // Everything in this claim is waiting for a retry: stop, the lease brings it back later.
    if (retrying === rows.length) break;
  }
  return NextResponse.json({ state: "ok", delivered }, { headers: NO_STORE });
}
