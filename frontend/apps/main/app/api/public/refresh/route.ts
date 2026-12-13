import { NextResponse } from "next/server";
import { formAdminClient } from "../../../../lib/form-server";
import { refreshPublic } from "../../../../lib/public-refresh";
import { publicAreasFromDatabase, REFRESH_NONCE } from "../../../../lib/db-refresh";

export const dynamic = "force-dynamic";
export const maxDuration = 10;

const NO_STORE = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" } as const;

/**
 * Public pages after store or listing changes made outside the website (the Android app,
 * staff actions in the app, the daily store maintenance). The database posts a single-use
 * code here after the change commits; the code names the changed areas and the matching
 * cached pages are marked stale (rebuilt on their next visit). No shared secret: a code is
 * valid once, for 10 minutes, and only the database can create one.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { nonce?: unknown } | null;
  const nonce = typeof body?.nonce === "string" ? body.nonce : "";
  if (!REFRESH_NONCE.test(nonce)) return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });
  let areas: ReturnType<typeof publicAreasFromDatabase> = [];
  try {
    const { data, error } = await formAdminClient().rpc("public_refresh_consume", { p_nonce: nonce });
    if (error) return NextResponse.json({ error: "unavailable" }, { status: 503, headers: NO_STORE });
    areas = publicAreasFromDatabase(data);
  } catch {
    return NextResponse.json({ error: "unavailable" }, { status: 503, headers: NO_STORE });
  }
  if (!areas.length) return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });
  refreshPublic(...areas);
  return NextResponse.json({ ok: true, areas }, { headers: NO_STORE });
}
