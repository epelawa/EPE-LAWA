"use server";
import "server-only";
import { revalidatePath } from "next/cache";
import { adminRedirect as redirect } from "../../../lib/admin-redirect";
import { adminHref } from "../../../lib/admin-path";
import { createStaffClient } from "../../../lib/supabase";
import { deleteRecordings, ensureLiveInput, ingestDetails, setInputEnabled } from "../../../lib/cloudflare-stream";
import { cronDatabase } from "../../../../main/lib/cron-database";
import { fanoutPush } from "../../../../main/lib/push-fanout";

/**
 * Live News desk actions. Every write goes through the staff session, so RLS
 * (article.publish) is the authority; DB triggers audit each change and push a
 * Realtime "live-news" event to viewers. Stream credentials stay server-side.
 */

const UUID_RE = /^[0-9a-f-]{36}$/i;
type Db = Awaited<ReturnType<typeof createStaffClient>>;

async function finish(status: string): Promise<never> {
  revalidatePath(adminHref("/live"));
  revalidatePath("/live");
  return await redirect(adminHref(`/live?live=${encodeURIComponent(status)}`));
}

async function allowed(db: Db): Promise<boolean> {
  const { data, error } = await db.rpc("has_capability", { p_capability: "article.publish" });
  return !error && data === true;
}

async function lastInput(db: Db): Promise<string | null> {
  const { data } = await db.from("live_broadcasts").select("cf_input_uid").not("cf_input_uid", "is", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
  return (data as { cf_input_uid?: string | null } | null)?.cf_input_uid ?? null;
}

export async function createBroadcast(form: FormData): Promise<void> {
  const title = String(form.get("title") ?? "").trim();
  const summary = String(form.get("summary") ?? "").trim();
  const minutes = Math.round(Number(form.get("max_minutes") ?? 90));
  const record = form.get("record") === "yes";
  if (title.length < 3 || title.length > 140 || summary.length > 600 || !Number.isFinite(minutes) || minutes < 5 || minutes > 360) return await finish("invalid");
  const db = await createStaffClient();
  if (!(await allowed(db))) return await finish("denied");
  const input = await ensureLiveInput(await lastInput(db));
  if (input.state === "unconfigured") return await finish("unconfigured");
  if (input.state !== "ready") return await finish("cloudflare");
  const { data: user } = await db.auth.getUser();
  // Drop any earlier unused "ready" drafts so the desk never piles up idle rows.
  await db.from("live_broadcasts").delete().eq("status", "ready");
  const { error } = await db.from("live_broadcasts").insert({
    title,
    summary: summary || null,
    max_minutes: minutes,
    record,
    cf_input_uid: input.uid,
    playback_hls: input.hls,
    playback_iframe: input.iframe,
    created_by: user.user?.id ?? null,
  });
  return await finish(error ? "failed" : "created");
}

async function load(db: Db, id: string) {
  const { data } = await db.from("live_broadcasts").select("id,title,status,cf_input_uid,record,started_at").eq("id", id).maybeSingle();
  return data as { id: string; title: string; status: string; cf_input_uid: string | null; record: boolean; started_at: string | null } | null;
}

export async function goLive(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  if (!UUID_RE.test(id)) return await finish("invalid");
  const db = await createStaffClient();
  if (!(await allowed(db))) return await finish("denied");
  const row = await load(db, id);
  if (!row || (row.status !== "ready" && row.status !== "paused")) return await finish("stale");
  if (row.cf_input_uid) await setInputEnabled(row.cf_input_uid, true);
  const resuming = row.status === "paused";
  const patch = resuming ? { status: "live", paused_at: null } : { status: "live", started_at: new Date().toISOString(), paused_at: null };
  const { error } = await db.from("live_broadcasts").update(patch).eq("id", id).eq("status", row.status);
  if (error) return await finish(error.code === "23505" ? "busy" : "failed");
  if (!resuming && form.get("alert") === "yes") {
    try {
      await fanoutPush(cronDatabase(), "news", { title: "🔴 EPE LAWA is live", body: row.title, kind: "broadcast", url: "/live", tag: `live-${id}` });
    } catch {
      // the broadcast is already live; a failed alert must not undo it
    }
  }
  return await finish(resuming ? "resumed" : "live");
}

export async function pauseBroadcast(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  if (!UUID_RE.test(id)) return await finish("invalid");
  const db = await createStaffClient();
  if (!(await allowed(db))) return await finish("denied");
  const { error, count } = await db.from("live_broadcasts").update({ status: "paused", paused_at: new Date().toISOString() }, { count: "exact" }).eq("id", id).eq("status", "live");
  return await finish(error ? "failed" : count ? "paused" : "stale");
}

export async function endBroadcast(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  if (!UUID_RE.test(id)) return await finish("invalid");
  const db = await createStaffClient();
  if (!(await allowed(db))) return await finish("denied");
  const row = await load(db, id);
  if (!row || row.status === "ended") return await finish("stale");
  const { error } = await db.from("live_broadcasts").update({ status: "ended", ended_at: new Date().toISOString(), paused_at: null }).eq("id", id).neq("status", "ended");
  if (error) return await finish("failed");
  if (row.cf_input_uid) {
    await setInputEnabled(row.cf_input_uid, false);
    if (!row.record && row.started_at) await deleteRecordings(row.cf_input_uid, row.started_at);
  }
  return await finish("ended");
}

export async function deleteBroadcast(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  if (!UUID_RE.test(id)) return await finish("invalid");
  const db = await createStaffClient();
  if (!(await allowed(db))) return await finish("denied");
  const { error } = await db.from("live_broadcasts").delete().eq("id", id).in("status", ["ready", "ended"]);
  return await finish(error ? "failed" : "deleted");
}

export async function addTicker(form: FormData): Promise<void> {
  const text = String(form.get("text") ?? "").trim().replace(/\s+/g, " ");
  const rawUrl = String(form.get("url") ?? "").trim();
  const tone = String(form.get("tone") ?? "breaking");
  const hours = Math.round(Number(form.get("hours") ?? 6));
  let url: string | null = null;
  if (rawUrl) {
    try {
      const parsed = rawUrl.startsWith("/") ? new URL(rawUrl, "https://epelawa.com") : new URL(rawUrl);
      if (parsed.hostname === "epelawa.com" || parsed.hostname === "www.epelawa.com") url = `${parsed.pathname}${parsed.search}`.slice(0, 300);
    } catch {
      url = null;
    }
    if (!url || !/^\/[A-Za-z0-9/_?=&.%-]*$/.test(url)) return await finish("invalid");
  }
  if (text.length < 3 || text.length > 200 || !["breaking", "update", "live"].includes(tone)) return await finish("invalid");
  const db = await createStaffClient();
  if (!(await allowed(db))) return await finish("denied");
  const { data: user } = await db.auth.getUser();
  const expires = Number.isFinite(hours) && hours > 0 ? new Date(Date.now() + Math.min(hours, 168) * 3_600_000).toISOString() : null;
  const { error } = await db.from("news_ticker").insert({ text, url, tone, expires_at: expires, created_by: user.user?.id ?? null });
  return await finish(error ? "failed" : "ticker-added");
}

export async function clearTicker(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  const all = form.get("all") === "yes";
  if (!all && !UUID_RE.test(id)) return await finish("invalid");
  const db = await createStaffClient();
  if (!(await allowed(db))) return await finish("denied");
  const query = db.from("news_ticker").update({ active: false });
  const { error } = all ? await query.eq("active", true) : await query.eq("id", id);
  return await finish(error ? "failed" : "ticker-cleared");
}

export type IngestView = { ok: true; rtmpsUrl: string; streamKey: string; srtUrl: string | null; connected: boolean | null } | { ok: false; message: string };

/** Reveals the encoder settings to an authorized staff member; never stored or logged. */
export async function revealIngest(id: string): Promise<IngestView> {
  if (!UUID_RE.test(id)) return { ok: false, message: "Unknown broadcast." };
  const db = await createStaffClient();
  if (!(await allowed(db))) return { ok: false, message: "You need publishing rights to see the stream key." };
  const row = await load(db, id);
  if (!row?.cf_input_uid) return { ok: false, message: "This broadcast has no Cloudflare input yet." };
  const details = await ingestDetails(row.cf_input_uid);
  if (details.state === "unconfigured") return { ok: false, message: "Cloudflare Stream is not configured on the server." };
  if (details.state !== "ready") return { ok: false, message: "Cloudflare did not return the ingest details. Try again in a moment." };
  return { ok: true, rtmpsUrl: details.rtmpsUrl, streamKey: details.streamKey, srtUrl: details.srtUrl, connected: details.connected };
}
