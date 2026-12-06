import { publicDb } from "../../lib/supabase-public";
import { formAdminClient } from "../../lib/form-server";
import CommentThreadView, { type CommentRow } from "./comment-thread-view";

type Props = { articleId: string; slug: string };

/**
 * Public part of the comment thread, rendered with the cached story page: the
 * comments, which ones came from guests (for the label) and the helpful totals.
 * Posting, deleting, voting and moderating refresh the page (revalidatePath).
 */
export async function CommentThread({ articleId, slug }: Props) {
  const db = publicDb();
  const { data, error } = await db.from("comments").select("id,parent_id,body,state,created_at,guest_name,edited_at").eq("article_id", articleId).order("created_at", { ascending: true }).limit(100);
  const comments = (data ?? []) as CommentRow[];
  // Which comments came from guests at all (labelling). A service-role read of ids only; guest keys never leave the server.
  const guestCommentIds: string[] = [];
  if (comments.length > 0) {
    try {
      const { data: guestRows } = await formAdminClient().from("comments").select("id").eq("article_id", articleId).is("author_id", null).not("guest_key", "is", null).limit(200);
      for (const row of guestRows ?? []) guestCommentIds.push(String(row.id));
    } catch { /* Labels fall back to "Community member". */ }
  }
  const voteTargetIds = comments.filter((comment) => comment.state === "visible").map((comment) => comment.id);
  const voteTotals: Record<string, number> = {};
  if (voteTargetIds.length > 0) {
    // Totals include member and guest "helpful" marks.
    const { data: totals } = await db.rpc("comment_vote_totals", { p_comment_ids: voteTargetIds });
    for (const row of (totals ?? []) as { comment_id: string; total: number | string }[]) voteTotals[row.comment_id] = Number(row.total) || 0;
  }
  return <CommentThreadView articleId={articleId} slug={slug} comments={comments} guestCommentIds={guestCommentIds} voteTotals={voteTotals} error={Boolean(error)} />;
}
