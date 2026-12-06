import { NextResponse } from "next/server";
import { createClient } from "../../../../lib/supabase";
import { isReactionKind, parseReactionSummary, reactionTotal } from "../../../../lib/member-social";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const NO_STORE = { "cache-control": "no-store" } as const;

/**
 * Sets (or clears) the signed-in member's reaction on a post. One reaction per
 * member per post: choosing the same kind again removes it, choosing another
 * kind replaces it (forum_react_set). Requests without a kind keep the original
 * one-tap "support" toggle. The reply carries the confirmed summary.
 */
export async function POST(request: Request) {
  try {
    const body: unknown = await request.json();
    const source = (body && typeof body === "object" ? body : {}) as { postId?: unknown; kind?: unknown };
    const postId = typeof source.postId === "string" ? source.postId : "";
    if (!UUID.test(postId)) return NextResponse.json({ state: "invalid", count: null }, { headers: NO_STORE });
    const kind = source.kind === undefined ? "support" : source.kind;
    if (!isReactionKind(kind)) return NextResponse.json({ state: "invalid", count: null }, { headers: NO_STORE });
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("forum_react_set", { p_post_id: postId, p_kind: kind });
    if (error) {
      const code = typeof error === "object" && error && "message" in error ? String((error as { message?: unknown }).message) : "";
      const state = code === "not_authenticated" ? "signin" : code === "member_profile_required" ? "profile" : code === "post_not_available" ? "invalid" : "unavailable";
      return NextResponse.json({ state, count: null }, { headers: NO_STORE });
    }
    const summary = parseReactionSummary(data);
    return NextResponse.json({ state: "ok", count: reactionTotal(summary), counts: summary.counts, mine: summary.mine }, { headers: NO_STORE });
  } catch {
    return NextResponse.json({ state: "unavailable", count: null }, { headers: NO_STORE });
  }
}
