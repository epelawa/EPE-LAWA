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
const MAX_BYTES = 32_000;

/** Reads the body, stopping as soon as it is larger than the limit (a missing or wrong Content-Length does not help). */
async function readLimited(request: Request): Promise<string | "too-large"> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_BYTES) return "too-large";
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel().catch(() => undefined);
      return "too-large";
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    all.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(all);
}

export async function POST(request: Request) {
  const raw = await readLimited(request).catch(() => "");
  if (raw === "too-large") return NextResponse.json({ ok: false }, { status: 413, headers: NO_STORE });
  let body: unknown = null;
  try {
    body = raw ? JSON.parse(raw) : null;
  } catch {
    body = null;
  }
  const reports = parseReports(body);
  if (!reports.length) return NextResponse.json({ ok: true, stored: 0, retry: [] }, { headers: NO_STORE });
  if (!(await formRateAllowance("app_error", 60))) return NextResponse.json({ ok: false }, { status: 429, headers: NO_STORE });
  let stored = 0;
  // Positions (in the request's list) of reports that could not be saved, so the sender keeps only those.
  const retry: number[] = [];
  try {
    const db = formAdminClient();
    for (const report of reports) {
      const { error } = await db.rpc("app_error_record_v2", {
        p_platform: report.platform,
        p_version: report.version,
        p_place: report.place,
        p_message: report.message,
        p_stack: report.stack,
        p_screen: report.screen,
        p_occurred_at: report.occurredAt,
        p_event_id: report.eventId,
      });
      if (error) retry.push(report.index);
      else stored += 1;
    }
  } catch {
    return NextResponse.json({ ok: false }, { status: 503, headers: NO_STORE });
  }
  if (!stored) return NextResponse.json({ ok: false, stored, retry }, { status: 503, headers: NO_STORE });
  return NextResponse.json({ ok: true, stored, retry }, { headers: NO_STORE });
}
