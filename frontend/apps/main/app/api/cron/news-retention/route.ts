import { after, NextResponse } from "next/server";
import { cronDatabase } from "../../../../lib/cron-database";
import { cronRequestAuthorized } from "../../../../lib/cron-token";
import { drainNewsMedia } from "../../../../../admin/lib/news-media";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * News clean-up, storage half. Every night the database deletes last month's
 * news (news_retention_dispatch) and posts a single-use nonce here; this route
 * then removes the deleted stories' uploaded pictures from Cloudflare R2. An
 * external cron service may send the Cron page token instead.
 */
export async function POST(request: Request) {
  let authorized = cronRequestAuthorized(request.headers);
  if (!authorized) {
    const body = (await request.json().catch(() => null)) as { nonce?: unknown } | null;
    const nonce = typeof body?.nonce === "string" ? body.nonce : "";
    if (/^[a-f0-9]{64}$/.test(nonce)) {
      try {
        const { data } = await cronDatabase().rpc("news_retention_consume", { p_nonce: nonce });
        authorized = data === true;
      } catch {
        authorized = false;
      }
    }
  }
  if (!authorized) return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: { "cache-control": "no-store" } });
  after(async () => {
    try {
      await drainNewsMedia();
    } catch (error) {
      console.error("news picture clean-up failed", { message: error instanceof Error ? error.message : "unknown" });
    }
  });
  return NextResponse.json({ accepted: true }, { status: 202, headers: { "cache-control": "no-store" } });
}
