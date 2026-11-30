import { formAdminClient } from "../../../../lib/form-server";
import { popularRoutes } from "../../../../lib/ai/map-assistant";

export const runtime = "nodejs";

/**
 * The 20 most-asked map questions with their last good answers. The map page
 * keeps a copy on the device so these routes still answer offline. Only plain
 * route questions are ever stored (no numbers, emails or links), and only ones
 * asked at least twice are shared.
 */
export async function GET() {
  let routes: Awaited<ReturnType<typeof popularRoutes>> = [];
  try {
    routes = await popularRoutes(formAdminClient());
  } catch {
    routes = [];
  }
  return Response.json(
    { routes: routes.map(({ question, reply }) => ({ question, reply })) },
    { headers: { "cache-control": "public, max-age=600, s-maxage=3600, stale-while-revalidate=86400" } },
  );
}
