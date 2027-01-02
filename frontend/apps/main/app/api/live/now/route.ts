import { attributePublicTraffic } from "../../../../lib/traffic-attribution";
import { NextResponse } from "next/server";
import { getLiveSnapshot } from "../../../../lib/live-news";

// Live News snapshot for the website bar and the Android app. Public data only.
// The edge cache means thousands of open pages cost one database read every
// ~10 seconds; status changes are pushed separately over Realtime ("live-news").
export async function GET(request: Request) {
  attributePublicTraffic("live_snapshot",request);
  const snapshot = await getLiveSnapshot();
  return NextResponse.json(snapshot, {
    headers: { "cache-control": snapshot.state === "ok" ? "public, s-maxage=10, stale-while-revalidate=30" : "no-store" },
  });
}
