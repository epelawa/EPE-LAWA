import { NextResponse } from "next/server";
import { formAdminClient, formRateAllowance } from "../../../lib/form-server";
import { parseReports } from "../../../lib/error-reports";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" } as const;

/**
 * Crash and error reports from the Android app (x-epelawa-app: mobile) and the website.
 * Up to ten short reports per request, cleaned of anything personal, counted per day.
 * The owner reads them in Admin → App problems.
 */
export async function POST(request: Request) {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > 32_000) return NextResponse.json({ ok: false }, { status: 413, headers: NO_STORE });
  const body = await request.json().catch(() => null);
  const reports = parseReports(body);
  if (!reports.length) return NextResponse.json({ ok: true, stored: 0 }, { headers: NO_STORE });
  if (!(await formRateAllowance("app_error", 60))) return NextResponse.json({ ok: false }, { status: 429, headers: NO_STORE });
  let stored = 0;
  try {
    const db = formAdminClient();
    for (const report of reports) {
      const { error } = await db.rpc("app_error_record", {
        p_platform: report.platform,
        p_version: report.version,
        p_place: report.place,
        p_message: report.message,
        p_stack: report.stack,
        p_screen: report.screen,
      });
      if (!error) stored += 1;
    }
  } catch {
    return NextResponse.json({ ok: false }, { status: 503, headers: NO_STORE });
  }
  return NextResponse.json({ ok: true, stored }, { headers: NO_STORE });
}
