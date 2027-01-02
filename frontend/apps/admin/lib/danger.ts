import "server-only";

import { cronDatabase } from "../../main/lib/cron-database";
import { listBucket, removeObject, type BucketName } from "./storage-r2";
import { drainNewsMedia } from "./news-media";

/**
 * The owner's danger zone. Four bulk deletes, each behind a phrase the owner
 * types word for word. Only the owner (the two verified owner accounts) may run
 * them; the database checks that again for the two that run there.
 *
 *   Delete all files    every uploaded photo and file (Cloudflare R2 and
 *                       Supabase Storage). Database backups are left alone.
 *   Delete all backups  every database backup in R2.
 *   Delete all news     every article, with its comments, likes and views,
 *                       and the pictures uploaded for them.
 *   Delete all data     all content and activity. Accounts, staff, roles and
 *                       every setting stay exactly as they are.
 */

export type DangerAction = "files" | "backups" | "news" | "data" | "metrics";
export type DangerResult = { ok: boolean; message: string };

export const DANGER_PHRASES: Record<DangerAction, string> = {
  files: "DELETE ALL FILES",
  backups: "DELETE ALL BACKUPS",
  news: "DELETE ALL NEWS",
  data: "DELETE ALL DATA",
  metrics: "RESET ANALYTICS AND PAID ORDERS",
};

const BACKUP_PREFIX = "db-backups/";
/** Stay inside one server request; a big bucket finishes on the next press. */
const TIME_BUDGET_MS = 45_000;
const CONCURRENCY = 12;

type Db = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message?: string } | null }> };

export async function isOwner(db: Db): Promise<boolean> {
  try {
    const { data, error } = await db.rpc("staff_roles_authorized");
    return !error && data === true;
  } catch {
    return false;
  }
}

export function phraseMatches(action: DangerAction, typed: unknown): boolean {
  return typeof typed === "string" && typed.trim() === DANGER_PHRASES[action];
}

async function removeAll(bucket: BucketName, keys: string[], started: number): Promise<{ removed: number; failed: number; left: number }> {
  let next = 0;
  let removed = 0;
  let failed = 0;
  async function worker() {
    while (next < keys.length && Date.now() - started < TIME_BUDGET_MS) {
      const key = keys[next++];
      if (await removeObject(bucket, key)) removed += 1;
      else failed += 1;
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return { removed, failed, left: Math.max(0, keys.length - removed - failed) };
}

function count(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString("en-NG")} ${n === 1 ? one : many}`;
}

/** Every uploaded file in R2 (both buckets, backups excluded) and every Supabase Storage bucket. */
export async function deleteAllFiles(): Promise<DangerResult> {
  const started = Date.now();
  let removed = 0;
  let failed = 0;
  let left = 0;
  let reached = 0;
  for (const bucket of ["public", "private"] as const) {
    const inventory = await listBucket(bucket);
    if (inventory.state === "unconfigured") continue;
    if (inventory.state !== "ready") return { ok: false, message: "Cloudflare did not answer. Nothing more was deleted. Try again in a minute." };
    reached += 1;
    const keys = inventory.objects.map((object) => object.key).filter((key) => !key.startsWith(BACKUP_PREFIX));
    const outcome = await removeAll(bucket, keys, started);
    removed += outcome.removed;
    failed += outcome.failed;
    left += outcome.left + (inventory.complete ? 0 : 1);
  }

  // Supabase Storage is empty today, but anything put there later goes too.
  let supabaseReached = false;
  let supabaseFailed = false;
  let emptied = 0;
  try {
    const db = cronDatabase();
    const { data: buckets, error: listError } = await db.storage.listBuckets();
    if (listError) supabaseFailed = true;
    else {
      supabaseReached = true;
      for (const bucket of buckets ?? []) {
        const { error } = await db.storage.emptyBucket(bucket.id);
        if (error) failed += 1;
        else emptied += 1;
      }
    }
  } catch {
    // Not configured on this deployment: nothing stored there.
  }

  if (supabaseFailed) return { ok: false, message: `Deleted ${count(removed, "file")}, but the second file store did not answer. Press again to finish.` };
  if (!reached && !supabaseReached) return { ok: false, message: "File storage is not set up on this website, so there was nothing to delete." };
  if (left > 0) return { ok: true, message: `Deleted ${count(removed, "file")}. More are left. Press the button again to carry on.` };
  if (failed > 0) return { ok: false, message: `Deleted ${count(removed, "file")}, but ${count(failed, "file")} could not be deleted. Press again to retry.` };
  if (removed || emptied) return { ok: true, message: `Done. ${removed ? `Deleted ${count(removed, "file")}` : "Deleted the files"}${emptied ? ` and emptied ${count(emptied, "storage folder")}` : ""}. Backups were not touched.` };
  return { ok: true, message: "There were no files to delete." };
}

export async function deleteAllBackups(): Promise<DangerResult> {
  const started = Date.now();
  const inventory = await listBucket("private", BACKUP_PREFIX);
  if (inventory.state === "unconfigured") return { ok: false, message: "Backup storage is not set up on this website." };
  if (inventory.state !== "ready") return { ok: false, message: "Cloudflare did not answer. No backups were deleted. Try again in a minute." };
  const keys = inventory.objects.map((object) => object.key).filter((key) => key.startsWith(BACKUP_PREFIX));
  const outcome = await removeAll("private", keys, started);
  if (outcome.left > 0 || !inventory.complete) return { ok: true, message: `Deleted ${count(outcome.removed, "backup file")}. More are left. Press again to carry on.` };
  if (outcome.failed > 0) return { ok: false, message: `Deleted ${count(outcome.removed, "backup file")}, but ${count(outcome.failed, "file")} could not be deleted. Press again to retry.` };
  return { ok: true, message: outcome.removed ? `Done. Deleted ${count(outcome.removed, "backup file")}.` : "There were no backups to delete." };
}

export async function deleteAllNews(db: Db): Promise<DangerResult> {
  const { error } = await db.rpc("admin_danger_delete_all_news", { p_confirm: DANGER_PHRASES.news });
  if (error) return { ok: false, message: "The news could not be deleted. Nothing was changed. Try again in a moment." };
  // The database queued the stories' pictures; remove them from storage now.
  const pictures = await drainNewsMedia().catch(() => null);
  if (!pictures) return { ok: true, message: "Every news article, with its comments, likes and views, is gone. Its pictures will be removed from storage tonight." };
  if (pictures.left || pictures.failed) return { ok: true, message: `Every news article is gone. Removed ${count(pictures.removed, "picture")}; the rest are removed tonight, or press again.` };
  return { ok: true, message: `Done. Every news article, with its comments, likes, views${pictures.removed ? ` and ${count(pictures.removed, "picture")}` : ""}, is gone.` };
}

export async function wipeContent(db: Db): Promise<DangerResult> {
  const { error } = await db.rpc("admin_danger_wipe_content", { p_confirm: DANGER_PHRASES.data });
  if (error) return { ok: false, message: "The data could not be deleted. Nothing was changed. Try again in a moment." };
  return { ok: true, message: "Done. All content and activity is gone. Accounts, staff, roles and settings are exactly as they were. Uploaded files are separate: use “Delete all files” to remove them too." };
}

export async function resetMetrics(db: Db): Promise<DangerResult> {
  const { error } = await db.rpc("admin_danger_reset_metrics", { p_confirm: DANGER_PHRASES.metrics });
  if (error) return { ok: false, message: "The analytics and paid-order records could not be reset. Nothing was changed. Try again in a moment." };
  return { ok: true, message: "Done. Visitor, read, click, presence and paid-order records were reset. Accounts, content, settings, files and audit history were kept." };
}

export async function runDanger(db: Db, action: DangerAction, typed: unknown): Promise<DangerResult> {
  if (!(await isOwner(db))) return { ok: false, message: "Only the owner can use the danger zone." };
  if (!phraseMatches(action, typed)) return { ok: false, message: `Type ${DANGER_PHRASES[action]} exactly to confirm.` };
  switch (action) {
    case "files": return await deleteAllFiles();
    case "backups": return await deleteAllBackups();
    case "news": return await deleteAllNews(db);
    case "data": return await wipeContent(db);
    case "metrics": return await resetMetrics(db);
  }
}
