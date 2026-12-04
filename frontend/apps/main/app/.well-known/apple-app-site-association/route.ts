import { appleAssociation } from "../../../lib/app-links";

export const dynamic = "force-static";
export const revalidate = 3600;

/** iOS Universal Links (see lib/app-links.ts). 404 until APPLE_TEAM_ID is configured. */
export function GET() {
  const body = appleAssociation();
  if (!body) return new Response("Not configured", { status: 404, headers: { "Cache-Control": "public, max-age=300" } });
  return Response.json(body, { headers: { "Cache-Control": "public, max-age=3600, s-maxage=3600" } });
}
