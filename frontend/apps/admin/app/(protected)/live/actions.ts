"use server";
import "server-only";
import { revalidatePath } from "next/cache";
import { adminRedirect as redirect } from "../../../lib/admin-redirect";
import { adminHref } from "../../../lib/admin-path";
import { createStaffClient } from "../../../lib/supabase";
import { audioDownloadStatus, createAudioDownload, deleteRecordings, ensureLiveInput, ingestDetails, recordingsInWindow, setInputEnabled } from "../../../lib/cloudflare-stream";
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

/** Live News is admin-only: full admin access (the /admin gate) plus publishing rights. */
async function allowed(db: Db): Promise<boolean> {
  const [publish, admin] = await Promise.all([
    db.rpc("has_capability", { p_capability: "article.publish" }),
    db.rpc("has_capability", { p_capability: "admin.access" }),
  ]);
  return !publish.error && publish.data === true && !admin.error && admin.data === true;
}

async function lastInput(db: Db): Promise<string | null> {
  const { data } = await db.from("live_broadcasts").select("cf_input_uid").not("cf_input_uid", "is", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
  return (data as { cf_input_uid?: string | null } | null)?.cf_input_uid ?? null;
}

/**
 * True when another broadcast needs this input on: one that is live / paused, or a draft prepared
 * after `since` (the broadcast being closed). Older drafts are stale leftovers and never pin ingest on.
 */
async function inputInUse(db: Db, uid: string, exceptId: string, since: string): Promise<boolean> {
  const { data, error } = await db.from("live_broadcasts").select("id").eq("cf_input_uid", uid).neq("id", exceptId)
    .or(`status.in.(live,paused),and(status.eq.ready,created_at.gt."${since}")`).limit(1);
  return Boolean(error) || (data?.length ?? 0) > 0; // unsure → leave it on rather than cut someone off
}

/**
 * Switches ingest off unless another broadcast now uses the input.
 * Race-safe with createBroadcast, which inserts its row *before* enabling:
 * if a new row appears between our check and the disable, the re-check sees it
 * and switches ingest back on; if it appears later, its own enable runs after ours.
 */
async function shutDownInput(db: Db, uid: string, id: string, since: string): Promise<boolean> {
  if (await inputInUse(db, uid, id, since)) return true;
  const off = await setInputEnabled(uid, false);
  if (off && (await inputInUse(db, uid, id, since))) await setInputEnabled(uid, true);
  return off;
}

/** Start of this broadcast's recordings: its creation, or the previous broadcast's end on the input if later. */
async function recordingWindowStart(db: Db, row: LoadedRow): Promise<string> {
  if (!row.cf_input_uid) return row.created_at;
  const { data } = await db.from("live_broadcasts").select("ended_at").eq("cf_input_uid", row.cf_input_uid).eq("status", "ended").neq("id", row.id)
    .lte("ended_at", new Date().toISOString()).order("ended_at", { ascending: false }).limit(1).maybeSingle();
  const previous = (data as { ended_at: string | null } | null)?.ended_at;
  return previous && Date.parse(previous) > Date.parse(row.created_at) ? previous : row.created_at;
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
  const { data: inserted, error } = await db.from("live_broadcasts").insert({
    title,
    summary: summary || null,
    max_minutes: minutes,
    record,
    cf_input_uid: input.uid,
    playback_hls: input.hls,
    playback_iframe: input.iframe,
    created_by: user.user?.id ?? null,
  }).select("id").single();
  if (error || !inserted) return await finish("failed");
  const newId = (inserted as { id: string }).id;
  // Ingest on only after the row exists (see shutDownInput), so the encoder can connect and
  // staff can check it before going live. Viewers see nothing until Go live.
  if (!(await setInputEnabled(input.uid, true))) {
    await db.from("live_broadcasts").delete().eq("id", newId).eq("status", "ready");
    return await finish("cloudflare");
  }
  // Only now drop earlier unused drafts, so a Cloudflare failure above never costs staff their old draft.
  const { error: cleanup } = await db.from("live_broadcasts").delete().eq("status", "ready").neq("id", newId);
  return await finish(cleanup ? "created-old-draft" : "created");
}

type LoadedRow = { id: string; title: string; status: string; cf_input_uid: string | null; record: boolean; started_at: string | null; ended_at: string | null; created_at: string };

async function load(db: Db, id: string): Promise<LoadedRow | null> {
  const { data } = await db.from("live_broadcasts").select("id,title,status,cf_input_uid,record,started_at,ended_at,created_at").eq("id", id).maybeSingle();
  return data as LoadedRow | null;
}

export async function goLive(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  if (!UUID_RE.test(id)) return await finish("invalid");
  const db = await createStaffClient();
  if (!(await allowed(db))) return await finish("denied");
  const row = await load(db, id);
  if (!row || (row.status !== "ready" && row.status !== "paused")) return await finish("stale");
  // Never announce "live" unless Cloudflare confirms ingest is on.
  if (!row.cf_input_uid || !(await setInputEnabled(row.cf_input_uid, true))) return await finish("cloudflare");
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
  const endedAt = new Date().toISOString();
  const { error } = await db.from("live_broadcasts").update({ status: "ended", ended_at: endedAt, paused_at: null }).eq("id", id).neq("status", "ended");
  if (error) return await finish("failed");
  if (!row.cf_input_uid) return await finish("ended");
  const off = await shutDownInput(db, row.cf_input_uid, id, row.created_at);
  if (!row.record) await deleteRecordings(row.cf_input_uid, await recordingWindowStart(db, row), endedAt);
  return await finish(off ? "ended" : "ingest-on");
}

/** Retry for a failed shutdown: switches ingest off for an ended broadcast's input. */
export async function switchOffIngest(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  if (!UUID_RE.test(id)) return await finish("invalid");
  const db = await createStaffClient();
  if (!(await allowed(db))) return await finish("denied");
  const row = await load(db, id);
  if (!row?.cf_input_uid || row.status !== "ended") return await finish("stale");
  return await finish((await shutDownInput(db, row.cf_input_uid, id, row.created_at)) ? "ingest-off" : "ingest-on");
}

export async function deleteBroadcast(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  if (!UUID_RE.test(id)) return await finish("invalid");
  const db = await createStaffClient();
  if (!(await allowed(db))) return await finish("denied");
  const row = await load(db, id);
  if (!row || (row.status !== "ready" && row.status !== "ended")) return await finish("stale");
  // A discarded draft had ingest on for the encoder check: switch it off *before* removing the row,
  // so a Cloudflare failure keeps the draft (and its Discard button) for a retry.
  if (row.status === "ready" && row.cf_input_uid) {
    if (!(await shutDownInput(db, row.cf_input_uid, id, row.created_at))) return await finish("discard-ingest-on");
    await deleteRecordings(row.cf_input_uid, await recordingWindowStart(db, row), new Date().toISOString());
  }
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

/** Recordings live 30 days at Cloudflare (INPUT_POLICY.deleteRecordingAfterDays). */
const RECORDING_DAYS = 30;

/**
 * Offers an ended, recorded broadcast as a past show the app can download for offline
 * listening. Cloudflare makes an audio-only M4A of the longest recording in the broadcast's
 * window; the row stays "processing" until Cloudflare reports it ready (checked when this
 * page loads), and is public only until the recording's 30-day expiry.
 */
export async function offerDownload(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  if (!UUID_RE.test(id)) return await finish("invalid");
  const db = await createStaffClient();
  if (!(await allowed(db))) return await finish("denied");
  const row = await load(db, id);
  if (!row || row.status !== "ended" || !row.record || !row.cf_input_uid || !row.ended_at) return await finish("stale");
  const since = await recordingWindowStart(db, row);
  // The recording closes timeoutSeconds (60 s) after the encoder stops; allow a few minutes.
  const until = new Date(Date.parse(row.ended_at) + 10 * 60_000).toISOString();
  const [recording] = await recordingsInWindow(row.cf_input_uid, since, until);
  if (!recording) return await finish("no-recording");
  const download = await createAudioDownload(recording.uid);
  if (!download) return await finish("cloudflare");
  const { data: full } = await db.from("live_broadcasts").select("summary,started_at").eq("id", id).maybeSingle();
  const details = full as { summary?: string | null; started_at?: string | null } | null;
  const { error } = await db.from("live_recordings").upsert({
    broadcast_id: id,
    title: row.title.slice(0, 160),
    summary: details?.summary?.slice(0, 600) ?? null,
    video_uid: recording.uid,
    audio_url: download.url,
    status: download.status === "ready" && download.url ? "ready" : download.status === "error" ? "error" : "processing",
    duration_seconds: recording.duration || null,
    recorded_at: details?.started_at ?? recording.created,
    expires_at: new Date(Date.parse(recording.created) + RECORDING_DAYS * 86_400_000).toISOString(),
  }, { onConflict: "video_uid" });
  return await finish(error ? "failed" : "download-offered");
}

export async function withdrawDownload(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  if (!UUID_RE.test(id)) return await finish("invalid");
  const db = await createStaffClient();
  if (!(await allowed(db))) return await finish("denied");
  const { error } = await db.from("live_recordings").delete().eq("broadcast_id", id);
  return await finish(error ? "failed" : "download-withdrawn");
}

/** Called by the page: flips "processing" past shows to ready once Cloudflare finishes (max 3 checks per load). */
export async function refreshDownloadStatuses(rows: Array<{ id: string; video_uid: string; status: string }>): Promise<void> {
  const pending = rows.filter((row) => row.status === "processing").slice(0, 3);
  if (!pending.length) return;
  const db = await createStaffClient();
  if (!(await allowed(db))) return;
  await Promise.all(pending.map(async (row) => {
    const download = await audioDownloadStatus(row.video_uid);
    if (!download || download.status === "inprogress") return;
    await db.from("live_recordings").update(download.status === "ready" && download.url ? { status: "ready", audio_url: download.url } : { status: "error" }).eq("id", row.id).eq("status", "processing");
  }));
}
