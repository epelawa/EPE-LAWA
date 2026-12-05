import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { formAdminClient } from "../form-server";
import { finishRun, RunLog, startRun, type AiJob } from "./activity";
import { ensureAiActor } from "./actor";
import { anyAiKey, refreshKeys, unlimitedBudget, type Budget } from "./openrouter";
import { loadAiSettings, type AiSettings } from "./settings";
import { newsDue } from "./news-schedule";
import { runNewsJob } from "./jobs/news";
import { runEnquiryJob } from "./jobs/enquiries";
import { runBusinessJob } from "./jobs/businesses";
import { runAdsJob } from "./jobs/ads";
import { runModerationJob } from "./jobs/moderation";
import { runAdminLogJob } from "./jobs/admin-logs";
import { runSupportJob } from "./jobs/support";
import { runNewsReeditJob, unrevisedCount } from "./jobs/news-reedit";
import { jobDue, type ScheduledJob } from "./job-schedule";
import { refreshPublic, type PublicArea } from "../public-refresh";

/**
 * One autopilot pass. Scheduled passes (every 5 minutes from pg_cron, only
 * while autopilot is on) run whatever is due; a manual "Run now" runs one job
 * even when autopilot is off, in which case the AI only drafts and recommends
 * (approval mode) and every outcome is escalated for a human.
 */

export const AI_JOB_LABELS: Record<AiJob, string> = {
  news: "News desk",
  moderation: "Comment moderation",
  enquiries: "Enquiry replies",
  businesses: "Business verification",
  admin_logs: "Admin log explanations",
  ads: "Ad placement",
  support: "Support tickets",
};

const CAPABILITY: Record<AiJob, keyof AiSettings["capabilities"]> = {
  news: "news",
  moderation: "comment_moderation",
  enquiries: "enquiry_reply",
  businesses: "business_review",
  admin_logs: "admin_log_explain",
  ads: "ads",
  support: "support_reply",
};

/** Jobs whose autopilot results appear on public pages, and the pages they touch. */
const PUBLIC_AREA_OF_JOB: Partial<Record<AiJob, PublicArea>> = {
  news: "news", // new and re-edited stories
  moderation: "news", // hidden comments on story pages
  businesses: "business", // approved listings
  ads: "ads", // placed adverts
};

// Vercel Fluid compute allows 300 s per invocation on this project. Scheduled
// passes use 280 s; "Run now" from the admin page uses 240 s so the page answers in time.
const RUN_SECONDS = { schedule: 280, manual: 240 } as const;

/** Last time a scheduled job was due; older rows fall back to the job's own "last run" column. */
function lastDue(settings: AiSettings, job: ScheduledJob): string | null {
  if (settings.job_last_due[job]) return settings.job_last_due[job] ?? null;
  if (job === "admin_logs") return settings.last_explain_run_at;
  if (job === "ads") return settings.last_ads_run_at;
  return null;
}

async function lastRunStart(db: SupabaseClient, job: AiJob): Promise<string | null> {
  const { data } = await db.from("ai_runs").select("started_at").eq("job", job).in("status", ["success", "partial", "skipped"]).order("started_at", { ascending: false }).limit(1).maybeSingle();
  return data?.started_at ? String(data.started_at) : null;
}

export type PassResult = { ran: { job: AiJob; summary: string }[]; skipped: string | null };

export async function runAutopilotPass(options: { trigger: "schedule" | "manual"; job?: AiJob; triggeredBy?: string | null; onRunStarted?: (runId: string) => void; newsMode?: "write" | "reedit" }): Promise<PassResult> {
  const started = Date.now();
  const deadline = started + RUN_SECONDS[options.trigger] * 1000;
  const db = formAdminClient();
  const settings = await loadAiSettings(db);
  if (!settings) return { ran: [], skipped: "AI settings are missing (database migration not applied)." };
  if (options.trigger === "schedule" && !settings.autopilot_enabled) return { ran: [], skipped: "Autopilot is off." };
  await refreshKeys(db);
  if (!anyAiKey()) return { ran: [], skipped: "No AI provider key is saved (add one on the AI Scheduler page)." };

  // Never overlap passes: a pass still running (or crashed) in the last 6 minutes blocks scheduled starts.
  if (options.trigger === "schedule") {
    const { count } = await db.from("ai_runs").select("id", { count: "exact", head: true }).eq("status", "running").gte("started_at", new Date(started - 6 * 60_000).toISOString());
    if ((count ?? 0) > 0) return { ran: [], skipped: "Another pass is still running." };
  }
  await db.from("ai_runs").update({ status: "failed", finished_at: new Date().toISOString(), summary: "Stopped before finishing (time limit)." }).eq("status", "running").lt("started_at", new Date(started - 10 * 60_000).toISOString());

  let actorId: string;
  try {
    actorId = await ensureAiActor(db);
  } catch (error) {
    return { ran: [], skipped: `The AI staff identity could not be prepared: ${error instanceof Error ? error.message : "unknown"}` };
  }

  // No local request cap: jobs keep going for as long as OpenRouter accepts requests.
  const budget: Budget = unlimitedBudget();
  const publish = settings.autopilot_enabled;

  // Set times or the interval decide when news is due; stories owed from a run
  // that hit its time limit are written at the next pass.
  const newsSchedule = newsDue(settings, started);
  const newsTarget = !options.job && newsSchedule.due && newsSchedule.target === "owed" ? settings.news_owed : settings.articles_per_run;
  const due: AiJob[] = [];
  // Re-editing earlier AI stories under the current rules: on request, or in passes when no news is due.
  let newsReedit = options.job === "news" && options.newsMode === "reedit";
  if (options.job) due.push(options.job);
  else {
    if (settings.capabilities.news && newsSchedule.due) due.push("news");
    else if (settings.capabilities.news && (await unrevisedCount(db)) > 0) {
      due.push("news");
      newsReedit = true;
    }
    // Each job follows its own schedule (Admin → AI scheduler → Job schedules).
    const marked: Partial<Record<ScheduledJob, string>> = {};
    for (const job of ["moderation", "enquiries", "support", "businesses", "admin_logs", "ads"] as const) {
      if (!settings.capabilities[CAPABILITY[job]]) continue;
      const schedule = settings.job_schedules[job];
      if (!jobDue(schedule, lastDue(settings, job), started)) continue;
      due.push(job);
      if (schedule.mode === "interval" || schedule.mode === "times") marked[job] = new Date(started).toISOString();
    }
    if (Object.keys(marked).length) {
      await db.from("ai_settings").update({ job_last_due: { ...settings.job_last_due, ...marked } }).eq("id", 1);
    }
  }

  const ran: PassResult["ran"] = [];
  for (const job of due) {
    if (Date.now() > deadline - 30_000) break;
    if (!settings.capabilities[CAPABILITY[job]] && options.trigger === "schedule") continue;
    const needsModel = job !== "ads";
    if (needsModel && budget.stopped) {
      if (options.job) ran.push({ job, summary: `Not started: ${budget.stopped}.` });
      continue;
    }
    // Cheap pre-checks so idle jobs never create empty runs or spend requests.
    if (!options.job && job === "moderation") {
      const since = (await lastRunStart(db, "moderation")) ?? new Date(started - 24 * 3600_000).toISOString();
      const { count } = await db.from("comments").select("id", { count: "exact", head: true }).eq("state", "visible").gt("created_at", since);
      if (!count) continue;
    }
    if (!options.job && job === "enquiries") {
      const { count } = await db.from("private_enquiries").select("id", { count: "exact", head: true }).eq("status", "open");
      if (!count) continue;
      const { count: open } = await db.from("ai_activity").select("id", { count: "exact", head: true }).eq("action", "enquiry.escalate").eq("outcome", "escalated").is("resolved_at", null);
      if ((open ?? 0) >= count) continue;
    }
    if (!options.job && job === "support") {
      const { count } = await db.from("support_tickets").select("id", { count: "exact", head: true }).eq("status", "open").eq("needs_human", false);
      if (!count) continue;
    }
    if (!options.job && job === "businesses") {
      const { count } = await db.from("businesses").select("id", { count: "exact", head: true }).in("status", ["submitted", "reviewing"]).is("deleted_at", null);
      if (!count) continue;
      const { count: open } = await db.from("ai_activity").select("id", { count: "exact", head: true }).eq("action", "business.escalate").eq("outcome", "escalated").is("resolved_at", null);
      if ((open ?? 0) >= count) continue;
    }

    const runId = await startRun(db, job, options.trigger, options.triggeredBy ?? null);
    const log = new RunLog(db, runId, actorId);
    if (runId) options.onRunStarted?.(runId);
    await log.step(`Started ${AI_JOB_LABELS[job]} (${options.trigger === "manual" ? "Run now" : "scheduled"}${publish ? "" : ", approval mode — results go to a human"}). Free models only; it keeps going while the model gateway accepts requests.`);
    let summary = "";
    try {
      if (job === "news" && newsReedit) {
        summary = await runNewsReeditJob(db, { log, budget, deadline, publish, limit: options.trigger === "manual" ? 20 : 4 });
      } else if (job === "news") {
        const continuing = !options.job && newsSchedule.due && newsSchedule.reason === "owed";
        if (continuing) await log.step(`Continuing the last news run: ${newsTarget} more ${newsTarget === 1 ? "story is" : "stories are"} owed to reach ${settings.articles_per_run} per run.`);
        // A continuation keeps the schedule's clock; a scheduled or manual run restarts it.
        if (!continuing) await db.from("ai_settings").update({ last_news_run_at: new Date(started).toISOString() }).eq("id", 1);
        summary = await runNewsJob(db, { settings, log, budget, deadline, publish, target: newsTarget });
      } else if (job === "moderation") {
        const since = (await lastRunStart(db, "moderation")) ?? new Date(started - 24 * 3600_000).toISOString();
        summary = await runModerationJob(db, { log, budget, deadline, publish, since });
      } else if (job === "enquiries") {
        summary = await runEnquiryJob(db, { log, budget, deadline, publish });
      } else if (job === "support") {
        summary = await runSupportJob(db, { log, budget, deadline, publish });
      } else if (job === "businesses") {
        summary = await runBusinessJob(db, { log, budget, deadline, publish });
      } else if (job === "admin_logs") {
        // Scheduled: the full hours since the last explanation (1 to 24 hours). Manual "Explain now": the last six hours up to now.
        const end = new Date(started);
        if (options.trigger === "schedule") end.setUTCMinutes(0, 0, 0);
        const since = settings.last_explain_run_at ? Date.parse(settings.last_explain_run_at) : Number.NaN;
        const hours = options.trigger === "schedule" ? Math.min(24, Math.max(1, Number.isFinite(since) ? Math.ceil((end.getTime() - since) / 3600_000) : 1)) : 6;
        const start = new Date(end.getTime() - hours * 3600_000);
        summary = await runAdminLogJob(db, { log, budget, deadline, periodStart: start, periodEnd: end });
        await db.from("ai_settings").update({ last_explain_run_at: new Date(started).toISOString() }).eq("id", 1);
      } else if (job === "ads") {
        summary = await runAdsJob(db, { log, actorId, publish });
        await db.from("ai_settings").update({ last_ads_run_at: new Date(started).toISOString() }).eq("id", 1);
      }
    } catch (error) {
      console.error("ai job crashed", { job, message: error instanceof Error ? error.message : "unknown" });
      await log.record({ job, action: `${job}.run`, outcome: "failed", title: `${AI_JOB_LABELS[job]} stopped unexpectedly`, reason: error instanceof Error ? error.message.slice(0, 500) : "unknown error" });
      summary = "Stopped unexpectedly.";
    }
    await finishRun(db, runId, log, summary, { openrouter_stopped: budget.stopped ?? null, providers_exhausted: budget.exhausted ?? {}, mode: publish ? "autopilot" : "approval" });
    // Public pages are cached: show what the autopilot published, approved or hid right away
    // (marks pages stale only; each rebuilds on its next visit).
    const area = publish ? PUBLIC_AREA_OF_JOB[job] : undefined;
    if (area) refreshPublic(area);
    ran.push({ job, summary });
  }
  return { ran, skipped: null };
}
