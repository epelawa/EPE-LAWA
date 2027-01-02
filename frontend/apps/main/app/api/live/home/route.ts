import { attributePublicTraffic } from "../../../../lib/traffic-attribution";
import { NextResponse } from "next/server";
import { getHomeBreakingStories, getLatestStories } from "../../../../lib/home-data";

// Lightweight live feed for open pages: breaking stories and the newest
// published stories. Public data only, no personal data. A short edge cache
// absorbs bursts (many open tabs share one response) without delaying news
// meaningfully; the clients still poll only while their tab is visible.
export async function GET(request: Request) {
  attributePublicTraffic("home_news",request);
  const at = Date.now();
  const [breaking, latest] = await Promise.all([getHomeBreakingStories(at), getLatestStories(8)]);
  return NextResponse.json({ at, breaking, latest }, { headers: { "cache-control": "public, s-maxage=15, stale-while-revalidate=30" } });
}
