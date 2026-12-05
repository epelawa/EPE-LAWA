"use server";
import "server-only";
import { revalidatePath } from "next/cache";
import { adminHref } from "../../../lib/admin-path";
import { createStaffClient } from "../../../lib/supabase";
import {
  audioDownloadStatus, createAudioDownload, createCameraUpload, deleteRecordings, deleteVideo, ensureLiveInput, finishCameraUpload,
  ingestDetails, KEEP_DAYS, setInputEnabled, videoDetails, videoPlayback, whipUrl,
} from "../../../lib/cloudflare-stream";
import type { LiveResult } from "./live-status";
import { cronDatabase } from "../../../../main/lib/cron-database";
import { fanoutPush } from "../../../../main/lib/push-fanout";

/**
 * Live News desk actions. Every write goes through the staff session, so RLS
 * (article.publish) is the authority; DB triggers audit each change and push a
 * Realtime "live-news" event to viewers. Stream credentials stay server-side.
 *
 * Every action RETURNS its status (no redirect): the studio page keeps a live
 * camera connection open, and a navigation would drop it mid-broadcast.
 */

const UUID_RE = /^[0-9a-f-]{36}$/i;
type Db = Awaited<ReturnType<typeof createStaffClient>>;

async function finish(status: string): Promise<LiveResult> {
  revalidatePath(adminHref("/live"));
  revalidatePath("/live");
  return { status };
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

export async function createBroadcast(form: FormData): Promise<LiveResult> {
  const title = String(form.get("title") ?? "").trim();
  const summary = String(form.get("summary") ?? "").trim();
  const minutes = Math.round(Number(form.get("max_minutes") ?? 90));
  const record = form.get("record") === "yes";
  const source = form.get("source") === "encoder" ? "encoder" : "camera";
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
    source,
    cf_input_uid: input.uid,
    // WebRTC broadcasts have no HLS at Cloudflare: leave it empty so older app versions show
    // "no video" instead of a player that never starts. Viewers use the Stream Player frame.
    playback_hls: source === "camera" ? null : input.hls,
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

export async function goLive(form: FormData): Promise<LiveResult> {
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

export async function pauseBroadcast(form: FormData): Promise<LiveResult> {
  const id = String(form.get("id") ?? "");
  if (!UUID_RE.test(id)) return await finish("invalid");
  const db = await createStaffClient();
  if (!(await allowed(db))) return await finish("denied");
  const { error, count } = await db.from("live_broadcasts").update({ status: "paused", paused_at: new Date().toISOString() }, { count: "exact" }).eq("id", id).eq("status", "live");
  return await finish(error ? "failed" : count ? "paused" : "stale");
}

export async function endBroadcast(form: FormData): Promise<LiveResult> {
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
export async function switchOffIngest(form: FormData): Promise<LiveResult> {
  const id = String(form.get("id") ?? "");
  if (!UUID_RE.test(id)) return await finish("invalid");
  const db = await createStaffClient();
  if (!(await allowed(db))) return await finish("denied");
  const row = await load(db, id);
  if (!row?.cf_input_uid || row.status !== "ended") return await finish("stale");
  return await finish((await shutDownInput(db, row.cf_input_uid, id, row.created_at)) ? "ingest-off" : "ingest-on");
}

export async function deleteBroadcast(form: FormData): Promise<LiveResult> {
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

export async function addTicker(form: FormData): Promise<LiveResult> {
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

export async function clearTicker(form: FormData): Promise<LiveResult> {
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

// ---- Camera broadcasts (WebRTC from the studio page) ----------------------------------

export type WhipView = { ok: true; url: string } | { ok: false; message: string };

/** WHIP publish URL for a camera broadcast. A credential: returned only to authorized staff, never stored. */
export async function cameraWhip(id: string): Promise<WhipView> {
  if (!UUID_RE.test(id)) return { ok: false, message: "Unknown broadcast." };
  const db = await createStaffClient();
  if (!(await allowed(db))) return { ok: false, message: "You need publishing rights to broadcast." };
  const { data } = await db.from("live_broadcasts").select("cf_input_uid,status,source").eq("id", id).maybeSingle();
  const row = data as { cf_input_uid: string | null; status: string; source: string } | null;
  if (!row?.cf_input_uid || row.status === "ended") return { ok: false, message: "This broadcast is not ready for the camera. Prepare a new one." };
  if (row.source !== "camera") return { ok: false, message: "This broadcast was prepared for an encoder app." };
  const whip = await whipUrl(row.cf_input_uid);
  if (whip.state === "unconfigured") return { ok: false, message: "Cloudflare Stream is not configured on the server." };
  if (whip.state !== "ready") return { ok: false, message: "Cloudflare did not return the camera (WebRTC) address. Try again in a moment." };
  return { ok: true, url: whip.url };
}

export type UploadView = { ok: true; uploadUrl: string; uid: string } | { ok: false; message: string };

const RECORDING_TTL_MS = KEEP_DAYS * 86_400_000;

/**
 * Starts the upload of one part of a camera recording. Cloudflare does not record WebRTC
 * broadcasts, so the studio records in the browser and sends the file straight to
 * Cloudflare (resumable tus). The row starts private (status none, no replay).
 */
export async function startCameraUpload(id: string, bytes: number, part: number, parts: number): Promise<UploadView> {
  if (!UUID_RE.test(id) || !Number.isInteger(part) || !Number.isInteger(parts) || part < 1 || parts < 1 || part > parts || parts > 20) return { ok: false, message: "Unknown recording." };
  const db = await createStaffClient();
  if (!(await allowed(db))) return { ok: false, message: "You need publishing rights to upload recordings." };
  const { data } = await db.from("live_broadcasts").select("title,summary,source,started_at,created_at").eq("id", id).maybeSingle();
  const row = data as { title: string; summary: string | null; source: string; started_at: string | null; created_at: string } | null;
  if (!row || row.source !== "camera") return { ok: false, message: "Only camera broadcasts are uploaded from the studio." };
  const name = parts > 1 ? `${row.title} (part ${part} of ${parts})` : row.title;
  const upload = await createCameraUpload({ bytes, name, broadcastId: id });
  if (upload.state === "unconfigured") return { ok: false, message: "Cloudflare Stream is not configured on the server." };
  if (upload.state !== "ready") return { ok: false, message: upload.detail ?? "Cloudflare refused the upload." };
  const { error } = await db.from("live_recordings").insert({
    broadcast_id: id,
    title: name.slice(0, 160),
    summary: row.summary?.slice(0, 600) ?? null,
    video_uid: upload.uid,
    status: "none",
    recorded_at: row.started_at ?? row.created_at,
    expires_at: new Date(Date.now() + RECORDING_TTL_MS).toISOString(),
  });
  if (error) {
    await deleteVideo(upload.uid);
    return { ok: false, message: "The recording could not be registered. Try again." };
  }
  return { ok: true, uploadUrl: upload.uploadUrl, uid: upload.uid };
}

/** Called when the browser has sent the last byte: tags the video and schedules its deletion. */
export async function finishCameraUploadAction(id: string, uid: string): Promise<LiveResult> {
  if (!UUID_RE.test(id) || !/^[0-9a-f]{32}$/.test(uid)) return await finish("invalid");
  const db = await createStaffClient();
  if (!(await allowed(db))) return await finish("denied");
  const { data } = await db.from("live_recordings").select("title").eq("video_uid", uid).eq("broadcast_id", id).maybeSingle();
  const title = (data as { title?: string } | null)?.title;
  if (!title) return await finish("stale");
  return await finish((await finishCameraUpload(uid, title, id)) ? "recording-uploaded" : "cloudflare");
}

/** A failed or cancelled upload: remove the half-made video and its row. */
export async function cancelCameraUpload(uid: string): Promise<LiveResult> {
  if (!/^[0-9a-f]{32}$/.test(uid)) return await finish("invalid");
  const db = await createStaffClient();
  if (!(await allowed(db))) return await finish("denied");
  await deleteVideo(uid);
  const { error } = await db.from("live_recordings").delete().eq("video_uid", uid);
  return await finish(error ? "failed" : "recording-deleted");
}

// ---- Recordings library: replays, past-show audio, delete -------------------------------

type RecordingRow = { id: string; broadcast_id: string; status: string; replay: boolean };

/**
 * Resolves a library card to its broadcast and checks the video really belongs to it
 * (a recording of the broadcast's input, a camera upload tagged for it, or a row we made).
 */
async function libraryTarget(db: Db, form: FormData) {
  const uid = String(form.get("uid") ?? "");
  const broadcastId = String(form.get("broadcast") ?? "");
  if (!/^[0-9a-f]{32}$/.test(uid) || !UUID_RE.test(broadcastId)) return null;
  const [row, existing, video] = await Promise.all([
    load(db, broadcastId),
    db.from("live_recordings").select("id,broadcast_id,status,replay").eq("video_uid", uid).maybeSingle(),
    videoDetails(uid),
  ]);
  if (!row || !video) return null;
  const recording = (existing.data as RecordingRow | null) ?? null;
  const belongs = (row.cf_input_uid && video.liveInput === row.cf_input_uid) || video.broadcastId === row.id || recording?.broadcast_id === row.id;
  return belongs ? { uid, row, recording, video } : null;
}

function expiryFor(video: { created: string; deletesAt: string | null }): string {
  if (video.deletesAt && Number.isFinite(Date.parse(video.deletesAt))) return video.deletesAt;
  return new Date(Date.parse(video.created) + RECORDING_TTL_MS).toISOString();
}

async function broadcastDetails(db: Db, id: string) {
  const { data } = await db.from("live_broadcasts").select("summary,started_at").eq("id", id).maybeSingle();
  return data as { summary?: string | null; started_at?: string | null } | null;
}

/** Publishes a ready recording as a video replay ("Watch again" on /live). */
export async function publishReplay(form: FormData): Promise<LiveResult> {
  const db = await createStaffClient();
  if (!(await allowed(db))) return await finish("denied");
  const target = await libraryTarget(db, form);
  if (!target) return await finish("no-match");
  if (target.video.state !== "ready") return await finish("replay-not-ready");
  const playback = videoPlayback(target.uid);
  if (!playback) return await finish("unconfigured");
  const replay = { replay: true, replay_iframe: playback.iframe, replay_hls: playback.hls, duration_seconds: target.video.duration || null, expires_at: expiryFor(target.video) };
  if (target.recording) {
    const { error } = await db.from("live_recordings").update(replay).eq("id", target.recording.id);
    return await finish(error ? "failed" : "replay-published");
  }
  const details = await broadcastDetails(db, target.row.id);
  const { error } = await db.from("live_recordings").insert({
    broadcast_id: target.row.id,
    title: target.row.title.slice(0, 160),
    summary: details?.summary?.slice(0, 600) ?? null,
    video_uid: target.uid,
    status: "none",
    recorded_at: details?.started_at ?? target.video.created,
    ...replay,
  });
  return await finish(error ? "failed" : "replay-published");
}

export async function unpublishReplay(form: FormData): Promise<LiveResult> {
  const uid = String(form.get("uid") ?? "");
  if (!/^[0-9a-f]{32}$/.test(uid)) return await finish("invalid");
  const db = await createStaffClient();
  if (!(await allowed(db))) return await finish("denied");
  // Keep the row while it still offers the audio download; otherwise it has no purpose.
  const { error } = await db.from("live_recordings").update({ replay: false }).eq("video_uid", uid).neq("status", "none");
  const { error: gone } = await db.from("live_recordings").delete().eq("video_uid", uid).eq("status", "none");
  return await finish(error || gone ? "failed" : "replay-removed");
}

/**
 * Offers a recording as a past show the app downloads for offline listening. Cloudflare
 * makes an audio-only M4A; the row stays "processing" until Cloudflare reports it ready
 * (checked when the page loads), and is public only until the recording expires.
 */
export async function offerAudio(form: FormData): Promise<LiveResult> {
  const db = await createStaffClient();
  if (!(await allowed(db))) return await finish("denied");
  const target = await libraryTarget(db, form);
  if (!target) return await finish("no-match");
  if (target.video.state !== "ready") return await finish("replay-not-ready");
  const download = await createAudioDownload(target.uid);
  if (!download) return await finish("cloudflare");
  const audio = {
    audio_url: download.url,
    status: download.status === "ready" && download.url ? "ready" : download.status === "error" ? "error" : "processing",
    duration_seconds: target.video.duration || null,
    expires_at: expiryFor(target.video),
  };
  if (target.recording) {
    const { error } = await db.from("live_recordings").update(audio).eq("id", target.recording.id);
    return await finish(error ? "failed" : "audio-offered");
  }
  const details = await broadcastDetails(db, target.row.id);
  const { error } = await db.from("live_recordings").insert({
    broadcast_id: target.row.id,
    title: target.row.title.slice(0, 160),
    summary: details?.summary?.slice(0, 600) ?? null,
    video_uid: target.uid,
    recorded_at: details?.started_at ?? target.video.created,
    ...audio,
  });
  return await finish(error ? "failed" : "audio-offered");
}

export async function withdrawAudio(form: FormData): Promise<LiveResult> {
  const uid = String(form.get("uid") ?? "");
  if (!/^[0-9a-f]{32}$/.test(uid)) return await finish("invalid");
  const db = await createStaffClient();
  if (!(await allowed(db))) return await finish("denied");
  // A published replay keeps its row (audio switched off); otherwise the row goes.
  const { error } = await db.from("live_recordings").update({ status: "none", audio_url: null }).eq("video_uid", uid).eq("replay", true);
  const { error: gone } = await db.from("live_recordings").delete().eq("video_uid", uid).eq("replay", false);
  return await finish(error || gone ? "failed" : "audio-withdrawn");
}

/** Deletes a recording at Cloudflare (storage stops) and anything published from it. */
export async function deleteRecording(form: FormData): Promise<LiveResult> {
  const uid = String(form.get("uid") ?? "");
  if (!/^[0-9a-f]{32}$/.test(uid)) return await finish("invalid");
  const db = await createStaffClient();
  if (!(await allowed(db))) return await finish("denied");
  // Unpublish first, so a Cloudflare failure never leaves a public row pointing at nothing.
  const { error } = await db.from("live_recordings").delete().eq("video_uid", uid);
  if (error) return await finish("failed");
  return await finish((await deleteVideo(uid)) ? "recording-deleted" : "cloudflare");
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
