import "server-only";

import { cronDatabase } from "../../main/lib/cron-database";
import { removeObject } from "./storage-r2";
import { newsMediaKey } from "./news-media-key";

export { NEWS_MEDIA_PREFIX, newsMediaKey } from "./news-media-key";

/**
 * Removes the pictures of deleted news from Cloudflare R2.
 *
 * The database queues the picture links of stories it deletes (the monthly
 * clean-up and "Delete all news"); only pictures no remaining story uses are
 * queued. Here each link is turned back into a storage key and removed, but
 * only our own news uploads (media/covers/…) are ever touched: outside links
 * (Wikimedia, other outlets) and pictures uploaded for anything else are just
 * dropped from the queue.
 */

type QueueRow = { id: number; url: string };

/** Work through the queue for up to ~40 seconds. Returns how many files were removed and how many are left. */
export async function drainNewsMedia(budgetMs = 40_000): Promise<{ removed: number; left: boolean; failed: number }> {
  const started = Date.now();
  const db = cronDatabase();
  let removed = 0;
  let failed = 0;
  for (let round = 0; round < 20 && Date.now() - started < budgetMs; round += 1) {
    const { data, error } = await db.rpc("media_delete_queue_take", { p_limit: 200 });
    if (error) throw new Error("media_delete_queue_take failed");
    const rows = (data ?? []) as QueueRow[];
    if (!rows.length) return { removed, left: false, failed };
    const done: number[] = [];
    const keys: string[] = [];
    let roundRemoved = 0;
    let next = 0;
    const worker = async () => {
      while (next < rows.length) {
        const row = rows[next++]!;
        const key = newsMediaKey(row.url);
        if (!key) { done.push(row.id); continue; } // Not ours: nothing to remove.
        if (await removeObject("public", key)) {
          done.push(row.id);
          keys.push(key);
          roundRemoved += 1;
        } else failed += 1;
      }
    };
    await Promise.all(Array.from({ length: 8 }, worker));
    removed += roundRemoved;
    const { error: doneError } = await db.rpc("media_delete_queue_done", { p_ids: done, p_keys: keys, p_removed: roundRemoved });
    if (doneError) throw new Error("media_delete_queue_done failed");
    if (rows.length < 200) return { removed, left: false, failed };
    if (!done.length) break; // Storage isn't answering; try again next run.
  }
  return { removed, left: true, failed };
}
