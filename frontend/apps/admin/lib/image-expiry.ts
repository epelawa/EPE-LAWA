import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { listBucket, removeObject, type BucketName } from './storage-r2';
import { isImageObject } from './storage-plan';
export const UNUSED_IMAGE_HOURS = 5;
export function expirableImage(object: { key: string; uploaded: string | null; contentType: string | null }, now = Date.now()): boolean {
  const at = Date.parse(object.uploaded ?? '');
  return /^(media|incoming)\/[A-Za-z0-9/_.-]+\.(webp|png|jpe?g|avif)$/.test(object.key) && !object.key.includes('..') && isImageObject(object) && Number.isFinite(at) && at <= now && now - at >= UNUSED_IMAGE_HOURS * 3600_000;
}
/** At most 100 observations per run, rotating inventory slice hourly. Claims
 * persist across a failed worker so it retries the exact same deletion token. */
export async function expireUnusedImages(db: SupabaseClient, dryRun: boolean) {
  const stats = { scanned: 0, eligible: 0, removed: 0, failed: 0, dryRun };
  const stopAt = Date.now()+180_000;
  const inventorySignal = AbortSignal.timeout(120_000);
  // Complete BOTH buckets before observing or deleting anything.
  const inventories = await Promise.all((['public','private'] as BucketName[]).map(async bucket => ({bucket,pages:await Promise.all(['media/','incoming/'].map(prefix=>listBucket(bucket,prefix,inventorySignal)))})));
  if(inventories.some(({pages})=>pages.some(page=>page.state!=='ready'||!page.complete)))throw new Error('incomplete_image_inventory');
  for (const {bucket,pages} of inventories) {
    const all = pages.flatMap((page) => page.state === 'ready' ? page.objects : []).filter((o) => expirableImage(o)).sort((a,b) => a.key.localeCompare(b.key));
    const batches = Math.max(1, Math.ceil(all.length/50));
    const offset = (Math.floor(Date.now()/3600_000)%batches)*50;
    for (const object of all.slice(offset,offset+50)) {
      if(Date.now()>=stopAt)throw new Error('cleanup_deadline');
      stats.scanned++;
      const observed = await db.rpc('image_expiry_observe',{ p_bucket: bucket, p_key: object.key });
      if (observed.error) throw new Error('reference_scan_failed');
    }
    const due = await db.from('image_expiry').select('object_key,claim_id').eq('bucket',bucket).neq('state','deleted').lte('first_unused_at',new Date(Date.now()-5*3600_000).toISOString()).order('first_unused_at').limit(50);
    if (due.error) throw new Error('expiry_ledger_unavailable');
    for (const row of due.data ?? []) {
      if(Date.now()>=stopAt)throw new Error('cleanup_deadline');
      stats.eligible++;
      if (dryRun) continue;
      const claimId = row.claim_id || crypto.randomUUID();
      const claimed = await db.rpc('image_expiry_claim',{ p_bucket: bucket, p_key: row.object_key, p_claim: claimId });
      if (claimed.error) throw new Error('reference_claim_failed');
      if (claimed.data !== true) continue;
      if (!await removeObject(bucket,row.object_key)) { stats.failed++; continue; }
      const done = await db.rpc('image_expiry_finish',{ p_bucket: bucket,p_key: row.object_key,p_claim: claimId });
      if (done.error || done.data !== true) stats.failed++; else stats.removed++;
    }
  }
  return stats;
}
