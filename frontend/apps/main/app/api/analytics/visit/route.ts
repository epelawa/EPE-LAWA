import { NextResponse } from "next/server";
import { createClient } from "../../../../lib/supabase";

const VIEWER_KEY = /^[a-f0-9]{32}$/;

/**
 * Records a real, de-duplicated daily visit for this browser. The browser only
 * supplies a random local viewer key; the database decides whether the pair was
 * already counted. Nothing about the request identifies a person.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ recorded: false }, { status: 400 });
  }
  const record = body && typeof body === "object" ? body as Record<string, unknown> : {};
  const viewerKey = typeof record.viewerKey === "string" ? record.viewerKey : "";
  if (!VIEWER_KEY.test(viewerKey)) {
    return NextResponse.json({ recorded: false }, { status: 400 });
  }
  try {
    const supabase = await createClient();
    const { error } = await supabase.rpc("record_site_visit", {
      p_visitor_key: viewerKey,
    });
    if (error) {
      console.error("record_site_visit failed", { code: error.code });
      return NextResponse.json({ recorded: false }, { status: 503 });
    }
    return NextResponse.json({ recorded: true });
  } catch {
    return NextResponse.json({ recorded: false }, { status: 503 });
  }
}
