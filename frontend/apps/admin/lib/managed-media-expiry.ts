import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { removeObject } from "./storage-r2";

export type ManagedMediaExpiryStats = { scanned: number; eligible: number; removed: number; failed: number; dryRun: boolean };

export async function expireManagedMedia(db: SupabaseClient, dryRun: boolean): Promise<ManagedMediaExpiryStats> {
  const stats: ManagedMediaExpiryStats = { scanned: 0, eligible: 0, removed: 0, failed: 0, dryRun };
  if (!dryRun) {
    const marked = await db.rpc("managed_media_expire_due");
    if (marked.error) throw new Error("expiry_mark_failed");
  }
  const due = await db.rpc("managed_media_cleanup_due", { p_limit: 50 });
  if (due.error) throw new Error("cleanup_inventory_failed");
  const rows = (due.data ?? []) as { asset_id: string; object_key: string }[];
  stats.scanned = rows.length;
  for (const row of rows) {
    stats.eligible += 1;
    if (dryRun) continue;
    const claim = crypto.randomUUID();
    const claimed = await db.rpc("managed_media_claim_cleanup", { p_id: row.asset_id, p_claim: claim });
    if (claimed.error) throw new Error("cleanup_claim_failed");
    if (claimed.data !== true) continue;
    const deleted = await removeObject("public", row.object_key);
    const finished = await db.rpc("managed_media_finish_cleanup", { p_id: row.asset_id, p_claim: claim, p_deleted: deleted });
    if (finished.error || finished.data !== true || !deleted) {
      stats.failed += 1;
      continue;
    }
    stats.removed += 1;
  }
  return stats;
}
