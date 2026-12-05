import { NextResponse } from "next/server";
import { createClient } from "../../../../../lib/supabase";
import { formAdminClient, formRateAllowance } from "../../../../../lib/form-server";
import { memberVoterKey, readGuestKey } from "../../../../../lib/guest-identity";
import type { ArticleReport, ArticleViewer, HiddenComment } from "../../../../../lib/article-viewer";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PRIVATE = { "Cache-Control": "private, no-store, max-age=0" } as const;
/** Story pages opened per network per hour. Generous: many readers share one mobile-network address. */
const VIEWER_READS_PER_NETWORK = 600;

/**
 * GET /api/news/<article id>/viewer — what the current reader needs on a story
 * page that is otherwise the same for everyone: sign-in state, saved and liked
 * state, which comments are theirs, their helpful marks, and staff moderation
 * tools. Story pages are cached on the CDN, so this small private read is the
 * only per-visitor request (browsers only; never cached).
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "invalid" }, { status: 400, headers: PRIVATE });
  // A script hammering this route would cost several database reads per call; when the
  // limit is hit the page simply keeps its signed-out view.
  if (!(await formRateAllowance("article_viewer", VIEWER_READS_PER_NETWORK))) {
    return NextResponse.json({ error: "busy" }, { status: 429, headers: { ...PRIVATE, "Retry-After": "600" } });
  }
  try {
    const db = await createClient();
    const [{ data: { user } }, commentRows] = await Promise.all([
      db.auth.getUser(),
      db.from("comments").select("id,state").eq("article_id", id).limit(200),
    ]);
    const visibleIds = ((commentRows.data ?? []) as { id: string; state: string }[]).filter((row) => row.state === "visible").map((row) => row.id);
    const guestKey = user ? null : await readGuestKey();
    const voterKey = user ? memberVoterKey(user.id) : guestKey;

    const [saved, own, reviewer, votes, liked, guestOwn] = await Promise.all([
      user ? db.from("saved_articles").select("id", { count: "exact", head: true }).eq("article_id", id) : Promise.resolve(null),
      user ? db.from("comments").select("id").eq("author_id", user.id).eq("article_id", id).limit(200) : Promise.resolve(null),
      user ? db.rpc("has_capability", { p_capability: "moderation.review" }) : Promise.resolve(null),
      votedIds(user?.id ?? null, guestKey, visibleIds),
      likedState(voterKey),
      guestCommentIds(guestKey),
    ]);
    const isReviewer = reviewer?.data === true;
    const [reports, hiddenComments] = isReviewer
      ? await Promise.all([
        db.from("comment_reports").select("id,comment_id,reason,note,created_at").eq("state", "open").order("created_at", { ascending: true }).limit(50)
          .then((result) => {
            // A failed read must not look like "no reports": fail the request so the page keeps what it showed.
            if (result.error) throw result.error;
            return (result.data ?? []) as ArticleReport[];
          }),
        // Read with the reviewer's own session (staff read policy), only for this story.
        db.from("comments").select("id,parent_id,body,state,created_at,guest_name,author_id").eq("article_id", id).eq("state", "hidden").order("created_at", { ascending: true }).limit(100)
          .then((result) => {
            if (result.error) throw result.error;
            return ((result.data ?? []) as (Omit<HiddenComment, "guest"> & { author_id: string | null })[])
              .map(({ author_id, ...row }) => ({ ...row, guest: author_id === null }));
          }),
      ])
      : [[] as ArticleReport[], [] as HiddenComment[]];
    // Admin reads below only ever look at ids for this one story; guest keys never leave the server.
    async function votedIds(userId: string | null, key: string | null, ids: string[]): Promise<string[]> {
      if (ids.length === 0) return [];
      try {
        if (userId) {
          const { data } = await db.from("comment_votes").select("comment_id").in("comment_id", ids).eq("user_id", userId).limit(500);
          return ((data ?? []) as { comment_id: string }[]).map((row) => String(row.comment_id));
        }
        if (!key) return [];
        const { data } = await formAdminClient().rpc("comment_guest_voted", { p_comment_ids: ids, p_voter_key: key });
        return ((data ?? []) as unknown[]).map((row) => typeof row === "string" ? row : String((row as { comment_id?: string; comment_guest_voted?: string }).comment_id ?? (row as { comment_guest_voted?: string }).comment_guest_voted ?? "")).filter(Boolean);
      } catch { return []; }
    }
    async function likedState(key: string | null): Promise<boolean> {
      if (!key) return false;
      try { return (await formAdminClient().rpc("article_like_state", { p_article_id: id, p_voter_key: key })).data === true; } catch { return false; }
    }
    async function guestCommentIds(key: string | null): Promise<string[]> {
      if (!key) return [];
      try {
        const { data } = await formAdminClient().from("comments").select("id").eq("article_id", id).eq("guest_key", key).limit(200);
        return ((data ?? []) as { id: string }[]).map((row) => String(row.id));
      } catch { return []; }
    }
    const body: ArticleViewer = {
      signedIn: Boolean(user),
      email: user?.email ?? null,
      saved: Boolean(user) && (saved?.count ?? 0) > 0,
      liked,
      ownCommentIds: ((own?.data ?? []) as { id: string }[]).map((row) => String(row.id)),
      ownGuestCommentIds: guestOwn,
      votedCommentIds: votes,
      reviewer: isReviewer,
      reports,
      hiddenComments,
    };
    return NextResponse.json(body, { headers: PRIVATE });
  } catch {
    return NextResponse.json({ error: "unavailable" }, { status: 503, headers: PRIVATE });
  }
}
