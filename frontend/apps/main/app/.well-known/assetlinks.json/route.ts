import { assetLinks } from "../../../lib/app-links";

export const dynamic = "force-static";
export const revalidate = 3600;

/** Android App Links verification (see lib/app-links.ts). Must be 200, JSON, no redirect. */
export function GET() {
  return Response.json(assetLinks(), { headers: { "Cache-Control": "public, max-age=3600, s-maxage=3600" } });
}
