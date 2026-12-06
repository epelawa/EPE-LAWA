import { revalidatePath } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { publicConfig } from "../../../../lib/supabase";
import { formAdminClient, formRateAllowance, formRateLimitedMessage } from "../../../../lib/form-server";
import { memberVoterKey } from "../../../../lib/guest-identity";
import { COMMENT_ACTIONS, commentErrorText, type CommentAction } from "../../../../lib/mobile-comments";
import { timedGlobal } from "../../../../lib/timed-fetch";

export const runtime = "nodejs";

/**
 * Story comments, likes and correction reports from the app (POST /api/mobile/comments).
 *
 * The app signs in with Supabase and sends its access token as a bearer JWT.
 * Every action uses the same rules and database functions as the website story
 * page: inserts go through the member's own session (row-level security), edit
 * and delete through the author-only `comment_edit` / `comment_delete`, likes
 * through the shared per-member voter key (so a like on the website and in the
 * app is the same like), with the website's per-network rate limits. Writes
 * refresh the cached website page for that story.
 *
 * Reading comments needs no account and stays a direct public read in the app.
 */
const NO_STORE = { "cache-control": "no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9][a-z0-9-]{0,200}$/;
const REASONS = new Set(["spam", "harassment", "hate", "misinformation", "privacy", "other"]);

function reply(status: number, body: Record<string, unknown>) {
  return Response.json(body, { status, headers: NO_STORE });
}
function bearer(request: Request): string | null {
  const match = /^Bearer\s+(.+)$/i.exec((request.headers.get("authorization") ?? "").trim());
  const token = match?.[1]?.trim();
  return token && token.length > 20 ? token : null;
}
function memberClient(jwt: string) {
  const { url, key } = publicConfig();
  return createClient(url, key, {
    global: timedGlobal({ Authorization: `Bearer ${jwt}` }),
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const ids = (rows: unknown, column: string): string[] =>
  Array.isArray(rows) ? rows.map((row) => (typeof row === "string" ? row : String((row as Record<string, unknown>)?.[column] ?? ""))).filter(Boolean) : [];

export async function POST(request: Request): Promise<Response> {
  const jwt = bearer(request);
  if (!jwt) return reply(401, { ok: false, message: "Sign in to comment and like stories." });
  let body: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 20_000) return reply(413, { ok: false, message: "That comment is too long." });
    body = JSON.parse(raw) as Record<string, unknown>;
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("shape");
  } catch {
    return reply(400, { ok: false, message: "The request could not be read." });
  }
  const action = text(body.action) as CommentAction;
  if (!(COMMENT_ACTIONS as readonly string[]).includes(action)) return reply(400, { ok: false, message: "Unknown action." });

  const db = memberClient(jwt);
  let user: { id: string; email_confirmed_at?: string | null };
  try {
    const { data, error } = await db.auth.getUser(jwt);
    if (error || !data.user) return reply(401, { ok: false, message: "Your session ended. Sign in again." });
    user = data.user;
  } catch {
    return reply(503, { ok: false, message: "That did not go through. Try again in a moment." });
  }

  // Comments, votes and reports point at the member's profile row. Accounts
  // made in the app (or before the profile trigger) may not have one yet, and
  // then every write fails with a foreign-key error. Make sure it exists first;
  // it is idempotent and only ever touches the caller's own row.
  if (action !== "state" && action !== "like") {
    try { await db.rpc("ensure_my_profile"); } catch { /* the write below reports any real problem */ }
  }

  const articleId = text(body.articleId);
  const commentId = text(body.commentId);
  const slug = text(body.slug);
  const refresh = () => { if (SLUG.test(slug)) revalidatePath(`/news/${slug}`); };

  if (action === "state") {
    if (!UUID.test(articleId)) return reply(400, { ok: false, message: "Unknown story." });
    if (!(await formRateAllowance("article_viewer", 600))) return reply(429, { ok: false, message: formRateLimitedMessage });
    const key = memberVoterKey(user.id);
    const visible = Array.isArray(body.commentIds) ? body.commentIds.filter((id): id is string => typeof id === "string" && UUID.test(id)).slice(0, 200) : [];
    const [mine, votes, liked, likes] = await Promise.all([
      db.rpc("comment_my_ids", { p_article_id: articleId }),
      visible.length ? db.from("comment_votes").select("comment_id").in("comment_id", visible).eq("user_id", user.id).limit(500) : Promise.resolve({ data: [] }),
      key ? formAdminClient().rpc("article_like_state", { p_article_id: articleId, p_voter_key: key }) : Promise.resolve({ data: false }),
      db.rpc("article_like_total", { p_article_id: articleId }),
    ]);
    // A failed read must not look like "none of these are yours / you voted on
    // nothing": the app would cache that and hide Edit and Delete.
    if (mine.error || ("error" in votes && votes.error) || likes.error) return reply(503, { ok: false, message: "That did not go through. Try again in a moment." });
    return reply(200, {
      ok: true,
      ownIds: ids(mine.data, "comment_my_ids"),
      votedIds: ids(votes.data, "comment_id"),
      liked: liked.data === true,
      likes: Number(likes.data ?? 0) || 0,
      canPost: Boolean(user.email_confirmed_at),
    });
  }

  if (action === "like") {
    if (!UUID.test(articleId)) return reply(400, { ok: false, message: "Unknown story." });
    if (!(await formRateAllowance("engagement_like", 100))) return reply(429, { ok: false, message: formRateLimitedMessage });
    const key = memberVoterKey(user.id);
    if (!key) return reply(503, { ok: false, message: "Likes are not available right now." });
    const admin = formAdminClient();
    const { data, error } = await admin.rpc("article_like_toggle", { p_article_id: articleId, p_voter_key: key });
    if (error || typeof data !== "boolean") return reply(422, { ok: false, message: "That story cannot be liked right now." });
    const total = await admin.rpc("article_like_total", { p_article_id: articleId });
    return reply(200, { ok: true, liked: data, likes: Number(total.data ?? 0) || 0 });
  }

  if (action === "vote") {
    if (!UUID.test(commentId)) return reply(400, { ok: false, message: "Unknown comment." });
    if (!(await formRateAllowance("engagement_like", 100))) return reply(429, { ok: false, message: formRateLimitedMessage });
    const { data, error } = await db.rpc("comment_vote_toggle", { p_comment_id: commentId });
    if (error || typeof data !== "boolean") return reply(422, { ok: false, message: commentErrorText(error?.message, error?.code) });
    const { data: totals } = await db.rpc("comment_vote_totals", { p_comment_ids: [commentId] });
    const row = ((totals ?? []) as { comment_id: string; total: number | string }[]).find((item) => item.comment_id === commentId);
    refresh();
    return reply(200, { ok: true, voted: data, count: Number(row?.total ?? 0) || 0 });
  }

  // Posting, editing and reporting need a confirmed email, like the website.
  if (action !== "delete" && !user.email_confirmed_at) return reply(403, { ok: false, message: "Confirm your email address first. Check your inbox for the link." });

  if (action === "post") {
    const parentId = text(body.parentId);
    const message = text(body.body);
    if (!UUID.test(articleId) || (parentId && !UUID.test(parentId))) return reply(400, { ok: false, message: "Unknown story." });
    if (message.length < 1 || message.length > 4000) return reply(400, { ok: false, message: "Write between 1 and 4,000 characters." });
    if (!(await formRateAllowance("member_comment", 30))) return reply(429, { ok: false, message: "Too many comments from this network in the last hour. Please wait a while and try again." });
    const { data, error } = await db.from("comments").insert({ article_id: articleId, parent_id: parentId || null, author_id: user.id, body: message }).select("id").single();
    if (error) return reply(422, { ok: false, message: error.code === "42501" ? "Your account cannot post right now." : commentErrorText(error.message, error.code) });
    refresh();
    return reply(200, { ok: true, id: (data as { id?: string } | null)?.id ?? null, message: "Posted. Readers can see it now." });
  }

  if (action === "edit") {
    const message = text(body.body);
    if (!UUID.test(commentId)) return reply(400, { ok: false, message: "Unknown comment." });
    if (message.length < 1 || message.length > 4000) return reply(400, { ok: false, message: "Write between 1 and 4,000 characters." });
    if (!(await formRateAllowance("member_comment", 30))) return reply(429, { ok: false, message: "Too many changes from this network in the last hour. Please wait a while and try again." });
    const { error } = await db.rpc("comment_edit", { p_comment_id: commentId, p_body: message });
    if (error) return reply(422, { ok: false, message: commentErrorText(error.message, error.code) });
    refresh();
    return reply(200, { ok: true, message: "Updated. Readers see it marked Edited." });
  }

  if (action === "delete") {
    if (!UUID.test(commentId)) return reply(400, { ok: false, message: "Unknown comment." });
    const { error } = await db.rpc("comment_delete", { p_comment_id: commentId });
    if (error) return reply(422, { ok: false, message: commentErrorText(error.message, error.code) });
    refresh();
    return reply(200, { ok: true, message: "Deleted. Replies stay; your words are gone." });
  }

  if (action === "correction") {
    // "Suggest a correction" under a story: the website's member path (member_file_correction), same limits.
    const reason = text(body.reason);
    if (!UUID.test(articleId)) return reply(400, { ok: false, message: "Unknown story." });
    if (reason.length < 10 || reason.length > 2000) return reply(400, { ok: false, message: "Describe the error in 10 or more characters, up to 2,000." });
    if (!(await formRateAllowance("article_correction"))) return reply(429, { ok: false, message: formRateLimitedMessage });
    const { data, error } = await db.rpc("member_file_correction", { p_article_id: articleId, p_reason: reason });
    if (error || typeof data !== "string") return reply(422, { ok: false, message: "We could not record the correction. Please try again in a moment." });
    return reply(200, { ok: true, message: "Thank you. Your correction report has reached the newsroom desk." });
  }

  // report
  const reason = text(body.reason);
  const note = text(body.note);
  if (!UUID.test(commentId) || !REASONS.has(reason) || note.length > 1000) return reply(400, { ok: false, message: "Choose a reason (and keep the note under 1,000 characters)." });
  const { error } = await db.from("comment_reports").insert({ comment_id: commentId, reporter_id: user.id, reason, note: note || null });
  if (error) return reply(422, { ok: false, message: commentErrorText(error.message, error.code) });
  return reply(200, { ok: true, message: "Sent privately to the moderators. Thank you." });
}
