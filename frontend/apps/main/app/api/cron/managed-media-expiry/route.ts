import { cronRequestAuthorized } from "../../../../lib/cron-token";
import { cronDatabase } from "../../../../lib/cron-database";
import { expireManagedMedia } from "../../../../../admin/lib/managed-media-expiry";
import { perfLog } from "../../../../lib/perf-log";

export const dynamic = "force-dynamic";
export const maxDuration = 300;
const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };

export async function POST(request: Request) {
  if (!cronRequestAuthorized(request.headers)) return Response.json({ state: "unauthorized" }, { status: 401, headers });
  const start = performance.now();
  const dryRun = process.env.MANAGED_MEDIA_CLEANUP_ENABLED !== "1";
  let db: ReturnType<typeof cronDatabase> | undefined;
  try {
    db = cronDatabase();
    const audit = await db.rpc("managed_media_cleanup_audit", { p_state: "started", p_stats: { dryRun } });
    if (audit.error) throw new Error("audit_unavailable");
    const stats = await expireManagedMedia(db, dryRun);
    const recorded = await db.rpc("managed_media_cleanup_audit", { p_state: stats.failed ? "partial" : "completed", p_stats: stats });
    if (recorded.error) throw new Error("audit_unavailable");
    perfLog({ route: "/api/cron/managed-media-expiry", op: "cleanup", ms: performance.now() - start, outcome: stats.failed ? "error" : "ok", category: dryRun ? "dry_run" : "enabled" });
    return Response.json({ state: stats.failed ? "partial" : "ok", ...stats }, { headers, status: stats.failed ? 503 : 200 });
  } catch {
    if (db) {
      try { await db.rpc("managed_media_cleanup_audit", { p_state: "failed", p_stats: { dryRun } }); } catch { /* preserve the original failure */ }
    }
    perfLog({ route: "/api/cron/managed-media-expiry", op: "cleanup", ms: performance.now() - start, outcome: "error", category: "stopped" });
    return Response.json({ state: "unavailable", dryRun }, { status: 503, headers });
  }
}

export function GET() {
  return Response.json({ state: "method_not_allowed" }, { status: 405, headers: { ...headers, Allow: "POST" } });
}
