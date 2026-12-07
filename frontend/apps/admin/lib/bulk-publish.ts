/**
 * Newsroom "publish these drafts": what the editor confirmed is exactly what is
 * published. The page sends one token per listed draft (article id, the revision
 * it showed and the version it showed); the action publishes only those, at that
 * revision. A draft not in the list, or edited after the page loaded (new
 * revision or version), stays private.
 */
export const BULK_PUBLISH_MAX = 200;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type BulkTarget = { id: string; revision: number; versionId: string };

export function bulkPublishToken(id: string, revision: number, versionId: string): string {
  return `${id}@${revision}@${versionId}`;
}

/** Parses and de-duplicates the confirmed list; anything malformed is dropped. */
export function parseBulkTargets(values: ReadonlyArray<unknown>): BulkTarget[] {
  const seen = new Set<string>();
  const out: BulkTarget[] = [];
  for (const value of values) {
    if (typeof value !== "string" || value.length > 120) continue;
    const [id, rev, versionId, extra] = value.split("@");
    if (extra !== undefined || !id || !versionId || !UUID.test(id) || !UUID.test(versionId) || !/^\d{1,9}$/.test(rev ?? "")) continue;
    const revision = Number(rev);
    if (revision < 1 || seen.has(id.toLowerCase())) continue;
    seen.add(id.toLowerCase());
    out.push({ id: id.toLowerCase(), revision, versionId: versionId.toLowerCase() });
    if (out.length >= BULK_PUBLISH_MAX) break;
  }
  return out;
}
