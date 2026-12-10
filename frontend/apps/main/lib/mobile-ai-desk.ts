import "server-only";

/**
 * Read-only views for the app's admin screens that match the website's AI
 * Scheduler, AI processes and Settings pages (POST /api/mobile/admin,
 * actions "view.ai-desk", "view.ai-run" and "view.settings"). The route checks
 * that the caller is the owner or a Super admin before any of these run; the
 * reads use the caller's own staff token (RLS) wherever the website page does.
 *
 * Saved API keys are never returned — only whether one is saved, when, and
 * whether the server can still open it — exactly like the website page.
 */
import { createStaffClient } from "../../admin/lib/supabase";
import { systemReadiness } from "../../admin/lib/system-status";
import { formAdminClient } from "./form-server";
import { AI_CAPABILITIES, AI_SETTINGS_COLUMNS, MAX_MODELS_PER_JOB, MODEL_JOBS, normaliseSettings } from "./ai/settings";
import { AI_JOB_LABELS } from "./ai/runner";
import { keyStatus, loadFreeModels, providerStatuses, type ModelList } from "./ai/openrouter";
import { parseModelRef, providerById } from "./ai/providers";
import { savedKeyInfo, vaultReady, type SavedKeyInfo } from "./ai/key-vault";
import { describeJobSchedule, JOB_INTERVAL_LIMITS, SCHEDULED_JOBS } from "./ai/job-schedule";
import { NEWS_LIMITS, nextNewsSlot } from "./ai/news-schedule";
import { to12h } from "./clock12";

const RUN_COLUMNS = "id,job,trigger,started_at,finished_at,status,summary,progress,progress_at";
const ACTIVITY_COLUMNS = "id,run_id,created_at,job,action,outcome,resource_type,resource_id,title,reason,model,details,resolved_at,resolution_note";

type Activity = { id: number; run_id: string | null; created_at: string; job: string; action: string; outcome: string; resource_type: string | null; resource_id: string | null; title: string | null; reason: string | null; model: string | null; details: Record<string, unknown> | null; resolved_at: string | null; resolution_note: string | null };

/** Only what the phone needs from an activity row; drafted replies are kept so the admin can approve them. */
function activityRow(row: Activity) {
  const details = (row.details ?? {}) as Record<string, unknown>;
  const sources = Array.isArray(details.sources) ? (details.sources as Array<Record<string, unknown>>).slice(0, 8).map((s) => ({ outlet: String(s.outlet ?? ""), title: String(s.title ?? ""), url: String(s.url ?? "") })).filter((s) => /^https:\/\//.test(s.url)) : [];
  return {
    id: row.id, runId: row.run_id, at: row.created_at, job: row.job, action: row.action, outcome: row.outcome,
    title: row.title, reason: row.reason, model: row.model,
    resourceType: row.resource_type, resourceId: row.resource_id,
    slug: typeof details.slug === "string" ? details.slug : null,
    subject: typeof details.subject === "string" ? details.subject : null,
    reply: row.action === "enquiry.escalate" && typeof details.reply === "string" ? details.reply.slice(0, 6000) : null,
    sources,
    resolvedAt: row.resolved_at, resolutionNote: row.resolution_note,
  };
}

export async function aiDeskView(): Promise<Record<string, unknown>> {
  const db = await createStaffClient();
  const [settingsResult, runsResult, escalations] = await Promise.all([
    db.from("ai_settings").select(AI_SETTINGS_COLUMNS).eq("id", 1).maybeSingle(),
    db.from("ai_runs").select(RUN_COLUMNS).order("started_at", { ascending: false }).limit(25),
    db.from("ai_activity").select(ACTIVITY_COLUMNS).eq("outcome", "escalated").is("resolved_at", null).order("created_at", { ascending: false }).limit(30),
  ]);
  const settings = normaliseSettings(settingsResult.data as Record<string, unknown> | null);
  if (settingsResult.error || !settings) return { ok: false, message: "The AI desk is not installed on this deployment yet." };

  let list: ModelList = { models: [], source: "none", loadedAt: null };
  let saved: SavedKeyInfo[] = [];
  let unrevised = 0;
  try {
    const service = formAdminClient();
    // Loading the model list also refreshes the saved keys the statuses below read.
    const [loaded, keys, meta] = await Promise.all([
      loadFreeModels(service),
      savedKeyInfo(service).catch(() => [] as SavedKeyInfo[]),
      service.from("ai_article_meta").select("article_id", { count: "exact", head: true }).is("revised_at", null),
    ]);
    list = loaded;
    saved = keys;
    unrevised = meta.count ?? 0;
  } catch { /* service key missing: the page says so through the empty lists */ }
  let key: Awaited<ReturnType<typeof keyStatus>> = { configured: false, reachable: false };
  try { key = await keyStatus(process.env, formAdminClient()); } catch { /* shown as not connected */ }

  const providers = providerStatuses().map(({ provider, configured, placeholder, from }) => {
    const info = saved.find((entry) => entry.provider === provider.id);
    const loaded = list.providers?.[provider.id];
    return {
      id: provider.id, label: provider.label, note: provider.freeNote, keyUrl: provider.keyUrl, env: provider.env[0],
      off: settings.disabled_providers.includes(provider.id), configured, placeholder, from,
      savedAt: info?.savedAt ?? null, readable: info ? info.readable : null,
      models: loaded?.count ?? 0, modelsError: loaded?.error ?? null,
    };
  });
  const runs = (runsResult.data ?? []) as Array<{ id: string; job: string; trigger: string; started_at: string; finished_at: string | null; status: string; summary: string | null; progress: string | null; progress_at: string | null }>;
  const next = nextNewsSlot(settings.news_times, Date.now());

  return {
    ok: true,
    settings: {
      autopilot: settings.autopilot_enabled,
      scheduleEnabled: settings.schedule_enabled,
      dailyStart: settings.daily_start?.slice(0, 5) ?? "06:00",
      dailyStop: settings.daily_stop?.slice(0, 5) ?? "23:00",
      autoOnAt: settings.auto_on_at,
      autoOffAt: settings.auto_off_at,
      newsInterval: settings.news_interval_minutes,
      newsTimes: settings.news_times,
      newsOwed: settings.news_owed,
      nextNewsAt: next ? new Date(next).toISOString() : null,
      articlesPerRun: settings.articles_per_run,
      pushDailyLimit: settings.push_daily_limit,
      breakingHours: settings.breaking_hours,
      breakingMax: settings.breaking_max,
      capabilities: settings.capabilities,
      jobSchedules: settings.job_schedules,
      jobModels: settings.job_models,
      updatedAt: settings.updated_at,
    },
    capabilities: AI_CAPABILITIES.filter((capability) => !("hidden" in capability)).map(({ key: id, label, hint }) => ({ key: id, label, hint })),
    jobs: Object.entries(AI_JOB_LABELS).map(([id, label]) => ({ key: id, label })),
    scheduledJobs: SCHEDULED_JOBS.map(({ key: id, label }) => ({ key: id, label, now: describeJobSchedule(settings.job_schedules[id], (value) => to12h(value)) })),
    modelJobs: MODEL_JOBS.map(({ key: id, label, hint }) => ({ key: id, label, hint })),
    maxModels: MAX_MODELS_PER_JOB,
    models: list.models.slice(0, 400).map((model) => ({ id: model.id, name: model.name, provider: providerById(parseModelRef(model.id).provider)?.label ?? "OpenRouter", context: model.context, json: model.json === true })),
    modelSource: list.source,
    modelError: list.error ?? null,
    limits: { news: NEWS_LIMITS, jobInterval: JOB_INTERVAL_LIMITS },
    key: { configured: key.configured, reachable: key.reachable, placeholder: key.placeholder === true, freeDailyRemaining: key.freeDailyRemaining ?? null, freeDailyLimit: key.freeDailyLimit ?? null },
    vault: vaultReady(),
    providers,
    unrevised,
    runs: runs.map((run) => ({ id: run.id, job: run.job, manual: run.trigger === "manual", startedAt: run.started_at, finishedAt: run.finished_at, status: run.status, summary: run.summary, progress: run.progress, live: run.status === "running" && Date.now() - Date.parse(run.progress_at ?? run.started_at) < 6 * 60_000 })),
    escalations: ((escalations.data ?? []) as Activity[]).map(activityRow),
  };
}

const RUN_ID = /^[0-9a-f-]{36}$/i;

/** One run with every step it took (the website's /ai-processes/runs/[id]). */
export async function aiRunView(id: string): Promise<Record<string, unknown>> {
  if (!RUN_ID.test(id)) return { ok: false, message: "That run could not be found." };
  const db = await createStaffClient();
  const [run, activity, calls] = await Promise.all([
    db.from("ai_runs").select(`${RUN_COLUMNS},stats,steps`).eq("id", id).maybeSingle(),
    db.from("ai_activity").select(ACTIVITY_COLUMNS).eq("run_id", id).order("created_at", { ascending: true }).limit(200),
    db.from("ai_model_calls").select("id,created_at,model,ok,http_status,latency_ms,error").eq("run_id", id).order("created_at", { ascending: true }).limit(200),
  ]);
  if (run.error || !run.data) return { ok: false, message: "That run could not be found." };
  const row = run.data as Record<string, unknown>;
  const steps = Array.isArray(row.steps) ? (row.steps as Array<Record<string, unknown>>).slice(-200).map((step) => ({ at: typeof step.at === "string" ? step.at : null, text: String(step.text ?? "").slice(0, 400) })).filter((step) => step.text) : [];
  return {
    ok: true,
    run: { id: row.id, job: row.job, label: AI_JOB_LABELS[row.job as keyof typeof AI_JOB_LABELS] ?? row.job, manual: row.trigger === "manual", startedAt: row.started_at, finishedAt: row.finished_at, status: row.status, summary: row.summary, progress: row.progress, live: row.status === "running" && Date.now() - Date.parse(String(row.progress_at ?? row.started_at)) < 6 * 60_000 },
    steps,
    activity: ((activity.data ?? []) as Activity[]).map(activityRow),
    calls: ((calls.data ?? []) as Array<{ id: number; created_at: string; model: string; ok: boolean; http_status: number | null; latency_ms: number | null; error: string | null }>).map((call) => ({ id: call.id, at: call.created_at, model: call.model, ok: call.ok, status: call.http_status, ms: call.latency_ms, error: call.error ? call.error.slice(0, 200) : null })),
  };
}

/** Website Settings: maintenance switch, what is switched on (names only, never values) and recent scheduled jobs. */
export async function settingsView(): Promise<Record<string, unknown>> {
  const db = await createStaffClient();
  let maintenance: { enabled: boolean; revision: number } | null = null;
  if (process.env.MAINTENANCE_GATE_ENABLED !== "false") {
    const { data, error } = await db.rpc("maintenance_admin_status");
    const first = Array.isArray(data) ? (data[0] as { enabled?: unknown; revision?: unknown } | undefined) : undefined;
    if (!error && typeof first?.enabled === "boolean" && Number.isSafeInteger(first?.revision)) maintenance = { enabled: first.enabled, revision: Number(first.revision) };
  }
  const tiles = systemReadiness(process.env).map((tile) => ({ label: tile.label, state: tile.state, detail: tile.description, missing: tile.missing }));
  const [cron, ownerCheck] = await Promise.all([
    db.from("cron_job_history").select("id,job_name,status,started_at,completed_at,duration_ms,error_message").order("started_at", { ascending: false }).limit(60),
    // Restoring owner authority is for the owner accounts themselves (as on the website).
    db.rpc("staff_roles_authorized"),
  ]);
  return {
    ok: true,
    owner: !ownerCheck.error && ownerCheck.data === true,
    maintenance,
    tiles,
    cron: cron.error ? null : (cron.data ?? []).map((row) => {
      const record = row as { id: number | string; job_name: string; status: string; started_at: string; completed_at: string | null; duration_ms: number | null; error_message: string | null };
      return { id: String(record.id), job: record.job_name, status: record.status, startedAt: record.started_at, completedAt: record.completed_at, ms: record.duration_ms, error: record.error_message ? record.error_message.slice(0, 300) : null };
    }),
  };
}
