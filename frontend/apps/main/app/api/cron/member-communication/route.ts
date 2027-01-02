import { cronRequestAuthorized } from "../../../../lib/cron-token";
import { formAdminClient } from "../../../../lib/form-server";
import { flushMemberCommunication } from "../../../../lib/member-communication";

export const dynamic = "force-dynamic";
export const maxDuration = 300;
const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } as const;

export async function POST(request: Request) {
  if (!cronRequestAuthorized(request.headers)) return Response.json({ state: "unauthorized" }, { status: 401, headers });
  try {
    const summary = await flushMemberCommunication(formAdminClient(), { deadline: Date.now() + 270_000 });
    return Response.json({ state: summary.disabled ? "disabled" : summary.retry > 0 ? "partial" : "ok", ...summary }, { headers });
  } catch (error) {
    console.error("member communication flush failed", { message: error instanceof Error ? error.message : "unknown" });
    return Response.json({ state: "unavailable" }, { status: 503, headers });
  }
}

export function GET() {
  return Response.json({ state: "method_not_allowed" }, { status: 405, headers: { ...headers, Allow: "POST" } });
}
