import { createStaffClient, runWithStaffToken, scopedStaffUserId } from "../../../../../admin/lib/supabase";
import { refreshPublic } from "../../../../lib/public-refresh";
import { getAdminAccessForToken } from "../../../../../admin/lib/supabase-access";
import { listLibrary, streamConfig, videoPlayback } from "../../../../../admin/lib/cloudflare-stream";
import {
  addTicker, cameraWhip, cancelCameraUpload, clearTicker, createBroadcast, deleteBroadcast, deleteRecording, endBroadcast,
  finishCameraUploadAction, goLive, pauseBroadcast, publishReplay, startCameraUpload, switchOffIngest, unpublishReplay,
} from "../../../../../admin/app/(protected)/live/actions";
import { statusLine } from "../../../../../admin/app/(protected)/live/live-status";
import { cronDatabase } from "../../../../lib/cron-database";
import { fanoutPush } from "../../../../lib/push-fanout";
import { sendTicketEmail } from "../../../../lib/support/tickets";
import { SUPPORT_STATUSES } from "../../../../lib/support/rules";
import { MOBILE_ADMIN_ACTIONS, capabilityFor, cleanAppLink, type MobileAdminAction } from "../../../../lib/mobile-admin";
import { runDanger, type DangerAction } from "../../../../../admin/lib/danger";
import { drainNewsMedia } from "../../../../../admin/lib/news-media";
import { WEB_ACTIONS, formFromFields, isWebAction } from "../../../../lib/mobile-web-actions";
import { outcomeFromError, outcomeFromResult, redirectTarget } from "../../../../lib/web-action-outcome";
import { relayStagedUpload, requestStagedUpload } from "../../../../../admin/lib/staged-upload-action";
import { listBackups } from "../../../../../admin/lib/backup-r2";
import { listBucket } from "../../../../../admin/lib/storage-r2";
import { AREA_LABELS, areaOf } from "../../../../../admin/lib/storage-plan";
import { formAdminClient } from "../../../../lib/form-server";
import { STEP_UP_FRESH_MS, checkStepUp, issueStepUp, revokeStepUp } from "../../../../lib/staff-step-up";
import { storeLogoDataUrl } from "../../../../lib/media-r2";
import { aiDeskView, aiRunView, settingsView } from "../../../../lib/mobile-ai-desk";
import { aiDeskOutcome } from "../../../../lib/ai/desk-results";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// The danger zone may take up to 45 seconds on a big bucket.
// 300 s like the Storage page: storage.compress / storage.remove keep working in `after()`
// for up to ~220 s, and `after()` shares this route's time budget.
export const maxDuration = 300;

/**
 * Admin mode of the Android app. Only the actions that need a server secret live
 * here (Cloudflare Stream for Live, push fan-out, support email); everything else
 * the app does straight against Supabase with the member's own session, where RLS
 * and the staff RPCs are the authority — exactly like the website admin.
 *
 * Every call carries the member's Supabase access token as a bearer token. It must
 * belong to a verified, active staff member with admin.access; the website's admin
 * actions then run unchanged with that token (runWithStaffToken), so the app and the
 * website can never drift apart in what they allow.
 */
const NO_STORE = { "cache-control": "no-store" };
// Story bodies and site pages travel through web.run, so the limit allows long text.
// media.store carries one compressed image (≈0.2–1 MB as base64), well under the 4.5 MB platform limit.
const MAX_BYTES = 3_000_000;
const UUID = /^[0-9a-f-]{36}$/i;

function reply(status: number, body: Record<string, unknown>) {
  return Response.json(body, { status, headers: NO_STORE });
}

/** Sign-in providers linked to the account (Supabase app_metadata and identities). */
function providersOf(user: { app_metadata?: { provider?: unknown; providers?: unknown }; identities?: Array<{ provider?: string }> | null } | null | undefined): string[] {
  if (!user) return [];
  const listed = Array.isArray(user.app_metadata?.providers) ? (user.app_metadata.providers as unknown[]).filter((p): p is string => typeof p === "string") : [];
  const single = typeof user.app_metadata?.provider === "string" ? [user.app_metadata.provider] : [];
  const identities = (user.identities ?? []).map((identity) => identity.provider).filter((p): p is string => typeof p === "string");
  return [...new Set([...listed, ...single, ...identities])];
}

function str(body: Record<string, unknown>, key: string, max = 2000): string {
  const value = body[key];
  return typeof value === "string" ? value.slice(0, max) : typeof value === "number" ? String(value) : "";
}

function form(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) if (value !== "") data.set(key, value);
  return data;
}

/** A status key from the live desk, with the same sentence the website shows. */
function result(status: string) {
  const line = statusLine(status);
  return { ok: line?.tone !== "danger", status, message: line?.text ?? "Done." };
}

async function liveState() {
  const db = await createStaffClient();
  const [{ data: rows }, { data: tickers }] = await Promise.all([
    db.from("live_broadcasts").select("id,title,summary,status,cf_input_uid,playback_iframe,max_minutes,record,likes,started_at,created_at")
      .in("status", ["ready", "live", "paused"]).order("created_at", { ascending: false }).limit(5),
    db.from("news_ticker").select("id,text,url,tone,expires_at").eq("active", true).order("created_at", { ascending: false }).limit(20),
  ]);
  type Row = { id: string; title: string; summary: string | null; status: string; playback_iframe: string | null; max_minutes: number; record: boolean; likes: number; started_at: string | null };
  const list = (rows ?? []) as Row[];
  const current = list.find((row) => row.status === "live" || row.status === "paused") ?? list.find((row) => row.status === "ready") ?? null;
  const now = Date.now();
  return {
    ok: true,
    configured: !("state" in streamConfig()),
    broadcast: current ? {
      id: current.id, title: current.title, summary: current.summary, status: current.status, iframe: current.playback_iframe,
      maxMinutes: current.max_minutes, record: current.record, likes: current.likes, startedAt: current.started_at,
    } : null,
    ticker: ((tickers ?? []) as Array<{ id: string; text: string; url: string | null; tone: string; expires_at: string | null }>)
      .filter((row) => !row.expires_at || Date.parse(row.expires_at) > now)
      .map((row) => ({ id: row.id, text: row.text, url: row.url, tone: row.tone, expiresAt: row.expires_at })),
  };
}

async function recordings() {
  const db = await createStaffClient();
  const [{ data: rows }, { data: recs }] = await Promise.all([
    db.from("live_broadcasts").select("id,title,cf_input_uid").order("created_at", { ascending: false }).limit(30),
    db.from("live_recordings").select("broadcast_id,video_uid,replay").gt("expires_at", new Date().toISOString()).limit(100),
  ]);
  const broadcasts = (rows ?? []) as Array<{ id: string; title: string; cf_input_uid: string | null }>;
  const known = (recs ?? []) as Array<{ broadcast_id: string | null; video_uid: string; replay: boolean }>;
  if ("state" in streamConfig()) return { ok: true, configured: false, recordings: [] };
  const inputs = [...new Set(broadcasts.map((row) => row.cf_input_uid).filter((uid): uid is string => Boolean(uid)))];
  const library = await listLibrary(inputs, known.map((row) => row.video_uid));
  if (library.state !== "ready") return { ok: false, message: "Cloudflare did not answer in time. Try again in a moment." };
  const byUid = new Map(known.map((row) => [row.video_uid, row]));
  return {
    ok: true,
    configured: true,
    recordings: library.videos.map((video) => {
      const row = byUid.get(video.uid);
      const broadcastId = row?.broadcast_id ?? video.broadcastId ?? null;
      const owner = broadcasts.find((entry) => entry.id === broadcastId);
      return {
        uid: video.uid,
        title: video.name ?? owner?.title ?? "Live recording",
        created: video.created,
        duration: video.duration,
        state: video.state,
        broadcastId,
        replay: row?.replay === true,
        sizeBytes: video.sizeBytes,
        deletesAt: video.deletesAt,
        thumbnail: videoPlayback(video.uid)?.thumbnail ?? null,
      };
    }),
  };
}

async function sendAlert(body: Record<string, unknown>) {
  const db = await createStaffClient();
  const title = str(body, "title", 200).trim();
  const text = str(body, "body", 1200).trim();
  const inApp = body.inApp === true;
  const push = body.push === true;
  if (!title || title.length > 140 || !text || text.length > 1000) return { ok: false, message: "Write a title (up to 140 characters) and a message (up to 1,000)." };
  if (!inApp && !push) return { ok: false, message: "Choose at least one way to send it." };
  const authorized = await db.rpc("staff_full_admin");
  if (authorized.error || authorized.data !== true) return { ok: false, message: "Only the owner or a Super admin can message everyone." };
  const link = cleanAppLink(str(body, "url", 400));
  let members = -1;
  if (inApp) {
    const { data, error } = await db.rpc("admin_member_message", { p_user_id: null, p_title: title, p_body: text });
    if (error) return { ok: false, message: "Nothing was sent: the database refused the message. Try again in a moment." };
    members = typeof data === "number" ? data : 0;
  }
  let devices = -1;
  if (push) {
    try {
      const outcome = await fanoutPush(cronDatabase(), "news", { title, body: text, kind: "broadcast", url: link ?? "/", tag: `broadcast-${Date.now()}` });
      devices = outcome ? outcome.sent : -2;
    } catch {
      devices = -2;
    }
  }
  const parts = [members >= 0 ? `${members.toLocaleString("en-NG")} members got an in-app message` : "", devices >= 0 ? `${devices.toLocaleString("en-NG")} phones and browsers got a push alert` : ""].filter(Boolean);
  if (devices === -2) parts.push("the push alert could not be sent");
  return { ok: devices !== -2 || members >= 0, message: `Sent: ${parts.join(", ")}.`, members, devices };
}

async function supportReply(body: Record<string, unknown>) {
  const id = str(body, "id", 40);
  const text = str(body, "body", 8000).trim();
  const internal = body.internal === true;
  const status = str(body, "status", 40);
  if (!UUID.test(id)) return { ok: false, message: "Unknown ticket." };
  if (text.length < 2 || text.length > 8000) return { ok: false, message: "Write a reply of at least 2 characters." };
  const db = await createStaffClient();
  const known = SUPPORT_STATUSES.some((entry) => entry.key === status);
  const { data, error } = await db.rpc("staff_support_reply", { p_id: id, p_body: text, p_internal: internal, p_status: known ? status : null });
  if (error || !data) return { ok: false, message: "The reply could not be saved. Try again." };
  if (internal) return { ok: true, message: "Internal note saved. The requester does not see it." };
  const ticket = data as { reference: string; requester_name: string; requester_email: string; subject: string; status: string };
  const emailed = await sendTicketEmail({ id, ...ticket }, ticket.status === "resolved" ? "resolved" : "staff", text, `${id}/staff/${Date.now()}`);
  return { ok: true, message: emailed ? "Reply sent and emailed to the requester." : "Reply saved, but the email could not be sent. The requester sees it on the ticket page." };
}

/** Itan Ilu Mi images and payment proofs: one client-compressed image, kept in the public media bucket. */
async function mediaStore(body: Record<string, unknown>) {
  const data = typeof body.data === "string" ? body.data : "";
  const folder = body.folder === "payments" ? "media/payments" : "media/itan";
  if (!/^data:image\/(jpeg|png|webp);base64,/.test(data)) return { ok: false, message: "Use a JPG, PNG or WebP image." };
  const stored = await storeLogoDataUrl(data, str(body, "name", 60) || "image", folder);
  if ("error" in stored) return { ok: false, message: stored.error === "too_large" ? "That image is larger than 5 MB." : stored.error === "unconfigured" ? "Image storage is not connected on this deployment." : "The image could not be stored. Try again." };
  return { ok: true, key: stored.key };
}

async function hasAny(capabilities: readonly string[] | "full"): Promise<boolean> {
  const db = await createStaffClient();
  if (capabilities === "full") {
    const { data, error } = await db.rpc("staff_full_admin");
    return !error && data === true;
  }
  const checks = await Promise.all(capabilities.map((capability) => db.rpc("has_capability", { p_capability: capability })));
  return checks.some((check) => !check.error && check.data === true);
}

async function allowedFor(action: MobileAdminAction, body: Record<string, unknown>): Promise<boolean> {
  const db = await createStaffClient();
  const needed = capabilityFor(action);
  if (needed === "per-action") {
    if (action === "web.run") return isWebAction(body.name) && await hasAny(WEB_ACTIONS[body.name].caps);
    if (action === "view.backups") return await hasAny(["backup.read", "backup.create", "backup.restore"]);
    if (action === "view.storage" || action === "view.ai") return await hasAny("full");
    if (action === "view.ai-desk" || action === "view.ai-run" || action === "view.settings") return await hasAny("full");
    if (action === "media.store") return await hasAny(["history.review", "business.review", "order.manage"]);
    // web.upload / web.upload-relay: requestStagedUpload and relayStagedUpload require an active staff role.
    return true;
  }
  const { data, error } = needed === "owner"
    ? await db.rpc("staff_roles_authorized")
    : await db.rpc("has_capability", { p_capability: needed });
  if (!error && data === true) return true;
  if (needed === "moderation.review") {
    const full = await db.rpc("has_capability", { p_capability: "admin.access" });
    return !full.error && full.data === true;
  }
  return false;
}

/** Runs one website admin action with the fields the website form would send. */
async function runWebAction(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const name = body.name;
  if (!isWebAction(name)) return { ok: false, message: "Unknown admin action." };
  const form = formFromFields(body.fields);
  if (!form) return { ok: false, message: "The form could not be read. Update the app and try again." };
  const spec = WEB_ACTIONS[name];
  const action = (await spec.load()) as unknown as (...args: unknown[]) => Promise<unknown>;
  try {
    const value = spec.call === "none" ? await action() : spec.call === "state" ? await action({ status: "idle", message: "" }, form) : await action(form);
    return outcomeFromResult(value);
  } catch (error) {
    const target = redirectTarget(error);
    if (!target) console.error("mobile web action failed", { name, message: error instanceof Error ? error.message.slice(0, 120) : "unknown" });
    if (target && name.startsWith("ai.")) return aiDeskReply(name, target, error);
    if (target && name === "settings.maintenance") {
      const done = /maintenance=saved/.test(target);
      return { ok: done, message: done ? "Maintenance setting updated." : "The setting could not be updated. Pull down to refresh and try again." };
    }
    if (target && name === "settings.owner-authority") {
      const done = /authority=restored/.test(target);
      return { ok: done, message: done ? "Owner capabilities are in place." : "The authority could not be restored. Confirm you are signed in with an Owner account and try again." };
    }
    return outcomeFromError(error);
  }
}

/**
 * AI desk actions redirect with a `result` code (or, for Run now, to the run's
 * live page). The app gets the same sentence the website shows, and the run id.
 */
function aiDeskReply(name: string, target: string, error: unknown): Record<string, unknown> {
  const run = /\/ai-processes\/runs\/([0-9a-f-]{36})/i.exec(target);
  if (run) return { ok: true, message: "Started. Follow it live below.", runId: run[1] };
  let url: URL | null = null;
  try { url = new URL(target, "https://epelawa.com"); } catch { url = null; }
  const result = url?.searchParams.get("result") ?? undefined;
  if (result === "ran" || result === "explained") return { ok: true, message: url?.searchParams.get("summary") || "Run finished." };
  const mapped = aiDeskOutcome(result, name === "ai.escalation-resolve" || name === "ai.reply-approve");
  return mapped ?? outcomeFromError(error);
}

async function backupsView() {
  const listed = await listBackups();
  if (listed.state === "unconfigured") return { ok: true, configured: false, backups: [] };
  if (listed.state !== "ready") return { ok: false, message: "The backup store did not answer. Try again in a moment." };
  return { ok: true, configured: true, backups: listed.backups.slice(0, 60).map((entry) => ({ key: entry.key, size: entry.size, uploaded: entry.uploaded, restorable: entry.restorable })) };
}

async function storageView() {
  let databaseBytes = 0;
  let tables: Array<{ name: string; bytes: number }> = [];
  let jobs: unknown[] = [];
  try {
    const service = formAdminClient();
    const [usage, jobRows] = await Promise.all([
      service.rpc("storage_db_usage"),
      service.from("storage_jobs").select("id,kind,scope,status,progress,stats,started_at,finished_at").order("started_at", { ascending: false }).limit(8),
    ]);
    const data = (usage.data ?? {}) as { database_bytes?: number; tables?: Array<{ name: string; bytes: number }> };
    databaseBytes = Number(data.database_bytes ?? 0);
    tables = Array.isArray(data.tables) ? data.tables.slice(0, 8) : [];
    jobs = jobRows.data ?? [];
  } catch { /* shown as unknown */ }
  const areas = new Map<string, { bytes: number; count: number }>();
  let filesReady = true;
  for (const bucket of ["public", "private"] as const) {
    const inventory = await listBucket(bucket);
    if (inventory.state !== "ready") { filesReady = false; continue; }
    for (const object of inventory.objects) {
      const label = AREA_LABELS[areaOf(object.key)] ?? "Other";
      const entry = areas.get(label) ?? { bytes: 0, count: 0 };
      entry.bytes += object.size;
      entry.count += 1;
      areas.set(label, entry);
    }
  }
  return {
    ok: true,
    databaseBytes,
    tables,
    jobs,
    filesReady,
    areas: [...areas.entries()].map(([label, entry]) => ({ label, ...entry })).sort((a, b) => b.bytes - a.bytes),
  };
}

/** The person's own AI chat (owner and Super admins), newest 60 messages, oldest first. */
async function aiView() {
  const userId = scopedStaffUserId();
  if (!userId) return { ok: false, message: "Sign in again to open the AI chat." };
  try {
    const service = formAdminClient();
    const [pref, read] = await Promise.all([
      service.from("ai_admin_chat_prefs").select("auto_confirm").eq("admin_id", userId).maybeSingle(),
      service.from("ai_admin_chat_messages").select("id,role,content,action_id,created_at").eq("admin_id", userId).order("created_at", { ascending: false }).limit(60),
    ]);
    if (read.error) return { ok: false, message: "The chat could not be loaded. Try again in a moment." };
    const messages = ((read.data ?? []) as Array<{ id: string; role: string; content: string; action_id: string | null; created_at: string }>).reverse();
    const ids = [...new Set(messages.map((m) => m.action_id).filter((id): id is string => Boolean(id)))];
    const acts = ids.length ? await service.from("ai_admin_chat_actions").select("id,status,needs_confirm").in("id", ids) : { data: [] };
    return { ok: true, autoConfirm: (pref.data as { auto_confirm?: boolean } | null)?.auto_confirm === true, messages, actions: acts.data ?? [] };
  } catch {
    return { ok: false, message: "The AI chat is not set up on this deployment." };
  }
}

async function run(action: MobileAdminAction, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const id = str(body, "id", 40);
  switch (action) {
    case "live.state": return await liveState();
    case "live.create": return result((await createBroadcast(form({ title: str(body, "title", 200), summary: str(body, "summary", 700), max_minutes: str(body, "maxMinutes", 4) || "90", record: body.record === false ? "" : "yes" }))).status);
    case "live.go": return result((await goLive(form({ id, alert: body.alert === true ? "yes" : "" }))).status);
    case "live.pause": return result((await pauseBroadcast(form({ id }))).status);
    case "live.end": return result((await endBroadcast(form({ id }))).status);
    case "live.discard": return result((await deleteBroadcast(form({ id }))).status);
    case "live.ingest-off": return result((await switchOffIngest(form({ id }))).status);
    case "live.whip": {
      const view = await cameraWhip(id);
      return view.ok ? { ok: true, url: view.url } : { ok: false, message: view.message };
    }
    case "live.ticker-add": return result((await addTicker(form({ text: str(body, "text", 300), url: str(body, "url", 400), tone: str(body, "tone", 20) || "breaking", hours: str(body, "hours", 4) || "6" }))).status);
    case "live.ticker-clear": return result((await clearTicker(form(body.all === true ? { all: "yes" } : { id }))).status);
    case "live.upload-start": {
      const view = await startCameraUpload(id, Number(body.bytes), Number(body.part), Number(body.parts));
      return view.ok ? { ok: true, uploadUrl: view.uploadUrl, uid: view.uid } : { ok: false, message: view.message };
    }
    case "live.upload-finish": return result((await finishCameraUploadAction(id, str(body, "uid", 40))).status);
    case "live.upload-cancel": return result((await cancelCameraUpload(str(body, "uid", 40))).status);
    case "live.recordings": return await recordings();
    case "live.replay": {
      const fields = form({ uid: str(body, "uid", 40), broadcast: str(body, "broadcastId", 40) });
      return result((await (body.on === true ? publishReplay(fields) : unpublishReplay(fields))).status);
    }
    case "live.recording-delete": return result((await deleteRecording(form({ uid: str(body, "uid", 40) }))).status);
    case "alerts.send": return await sendAlert(body);
    case "web.run": return await runWebAction(body);
    case "web.upload": {
      const target = await requestStagedUpload("image/webp", Number(body.bytes));
      return target ? { ok: true, url: target.url, key: target.key } : { ok: false, message: "Photo uploads from the app are not switched on. Ask the owner to turn on direct uploads, or add the photo on the website." };
    }
    case "web.upload-relay": {
      // The app's fallback when storage refuses its direct upload (see relayStagedUpload).
      const data = typeof body.data === "string" ? body.data : "";
      const match = /^data:image\/webp;base64,([A-Za-z0-9+/=]+)$/.exec(data);
      if (!match) return { ok: false, message: "The photo must be a WebP image." };
      const stored = await relayStagedUpload(new Uint8Array(Buffer.from(match[1], "base64")));
      if ("key" in stored) return { ok: true, key: stored.key };
      const messages: Record<typeof stored.error, string> = {
        staff: "Only active staff can add photos.",
        format: "The photo must be a WebP image.",
        too_large: "This photo is too large to send. Choose a smaller one.",
        unconfigured: "Image storage is not connected on this deployment.",
        unavailable: "Storage is busy. Try again in a moment.",
      };
      return { ok: false, message: messages[stored.error] };
    }
    case "media.store": return await mediaStore(body);
    // Answered in POST before any role check.
    case "admin.step-up":
    case "admin.step-down": return { ok: false, message: "Unknown admin action." };
    case "view.backups": return await backupsView();
    case "view.storage": return await storageView();
    case "view.ai": return await aiView();
    case "view.ai-desk": return await aiDeskView();
    case "view.ai-run": return await aiRunView(str(body, "id", 40));
    case "view.settings": return await settingsView();
    case "support.reply": return await supportReply(body);
    case "news.cleanup": {
      const db = await createStaffClient();
      const { data, error } = await db.rpc("staff_news_retention_run_now");
      if (error) return { ok: false, message: "The clean-up could not run. Nothing was changed. Try again in a moment." };
      const pictures = await drainNewsMedia().catch(() => null);
      const articles = Number((data as { articles?: number } | null)?.articles ?? 0);
      if (articles) refreshPublic("everything");
      return { ok: true, message: articles
        ? `Deleted ${articles} older ${articles === 1 ? "story" : "stories"}${pictures?.removed ? ` and ${pictures.removed} ${pictures.removed === 1 ? "picture" : "pictures"}` : ""}.${pictures?.left ? " More pictures are removed tonight." : ""}`
        : pictures?.removed ? `No older stories. Removed ${pictures.removed} leftover ${pictures.removed === 1 ? "picture" : "pictures"}.` : "Nothing to clean up: every story is from this month." };
    }
    case "danger.files":
    case "danger.backups":
    case "danger.news":
    case "danger.data":
    {
      const danger = action.slice("danger.".length) as DangerAction;
      const outcome = await runDanger(await createStaffClient(), danger, body.confirm);
      // Same as the website button: removing stories or data changes cached public pages everywhere.
      if (outcome.ok && danger !== "backups") refreshPublic("everything");
      return outcome;
    }
  }
}

export async function POST(request: Request): Promise<Response> {
  const match = /^Bearer\s+(\S+)$/i.exec((request.headers.get("authorization") ?? "").trim());
  const token = match?.[1];
  if (!token || token.length < 20 || token.length > 4096) return reply(401, { ok: false, message: "Sign in again to use admin mode." });
  if (Number(request.headers.get("content-length") ?? "0") > MAX_BYTES) return reply(413, { ok: false, message: "That request is too large." });
  let body: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BYTES) return reply(413, { ok: false, message: "That request is too large." });
    body = JSON.parse(raw) as Record<string, unknown>;
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("shape");
  } catch {
    return reply(400, { ok: false, message: "The request could not be read." });
  }
  const action = body.action;
  if (typeof action !== "string" || !(MOBILE_ADMIN_ACTIONS as readonly string[]).includes(action)) return reply(400, { ok: false, message: "Unknown admin action." });

  const access = await getAdminAccessForToken(token);
  if (!access.allowed || !access.userId) return reply(403, { ok: false, message: "This account does not have admin access." });
  const userId = access.userId;
  const stepUpToken = typeof body.stepUp === "string" ? body.stepUp : "";

  // Step-up: admin mode needs a short-lived confirmation (password, or a sign-in in the
  // last 10 minutes; Google accounts are confirmed by their Google sign-in) on top of the
  // ordinary app session; danger-zone actions need a fresh one.
  try {
    if (action === "admin.step-up") {
      const { data } = await formAdminClient().auth.admin.getUserById(userId);
      const outcome = await issueStepUp({
        userId,
        accessToken: token,
        email: data.user?.email ?? null,
        password: typeof body.password === "string" ? body.password.slice(0, 200) : undefined,
        device: str(body, "device", 120),
        providers: providersOf(data.user),
      });
      return reply(outcome.ok ? 200 : outcome.reason === "locked" ? 429 : 401, outcome.ok ? { ok: true, stepUp: outcome.token, expiresAt: outcome.expiresAt } : { ok: false, stepUpRequired: true, reason: outcome.reason, message: outcome.message });
    }
    if (action === "admin.step-down") {
      await revokeStepUp(userId, stepUpToken);
      return reply(200, { ok: true });
    }
    const step = await checkStepUp(userId, token, stepUpToken, action.startsWith("danger.") ? STEP_UP_FRESH_MS : undefined);
    if (step !== "ok") {
      // Builds made before step-up never send a token and cannot show the confirm panel:
      // tell them to update rather than asking for something they cannot do.
      if (step === "missing" && !stepUpToken && body.stepUpClient !== 1) {
        return reply(426, { ok: false, stepUpRequired: true, reason: "update_app", message: "Update EPE LAWA to the newest version to use admin mode. Your account is fine." });
      }
      return reply(401, { ok: false, stepUpRequired: true, reason: step, message: step === "stale" ? "Confirm it's you again to use the danger zone." : "Confirm it's you to use admin mode." });
    }
  } catch {
    return reply(500, { ok: false, message: "Admin mode could not be checked. Try again in a moment." });
  }
  try {
    return reply(200, await runWithStaffToken(token, async () => {
      // Each role sees only its own tools; the server checks the same thing.
      if (!(await allowedFor(action as MobileAdminAction, body))) return { ok: false, message: "Your role does not allow this." };
      return await run(action as MobileAdminAction, body);
    }, userId));
  } catch {
    return reply(500, { ok: false, message: "Something went wrong on the server. Try again in a moment." });
  }
}
