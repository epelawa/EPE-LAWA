/**
 * Story comments, likes and view counting in the app.
 *
 * Reading the thread needs no account: it is the same public read the website
 * story page makes (visible comments and author-deleted tombstones on published
 * stories, plus "helpful" totals). Everything a member does goes through
 * /api/mobile/comments with their session, which applies the website's rules,
 * rate limits and database functions and refreshes the website's cached page.
 * Members stay anonymous ("Community member"), exactly as on the website.
 */
import { siteRequest } from "../../lib/http";
import { rows, supabase } from "../../lib/supabase";
import { readJson, writeJson } from "../../lib/storage";
import { buildThread, newViewerKey, queueView, type CommentThread, type ReaderState, type StoryComment } from "./comments-core";
import { SERVER_BEHIND_MESSAGE, isServerBehind } from "../../lib/server-version";

export * from "./comments-core";

/** The newest 300 comments (buildThread puts them in order); new ones always show. */
export async function fetchCommentThread(articleId: string): Promise<CommentThread> {
  const list = await rows<StoryComment>(
    "story_comments",
    supabase().from("comments").select("id,parent_id,body,state,created_at,guest_name,edited_at").eq("article_id", articleId).order("created_at", { ascending: false }).limit(300),
  );
  const visible = list.filter((comment) => comment.state === "visible").map((comment) => comment.id);
  const votes: Record<string, number> = {};
  if (visible.length) {
    const totals = await rows<{ comment_id: string; total: number | string }>("comment_votes", supabase().rpc("comment_vote_totals", { p_comment_ids: visible }));
    for (const row of totals) votes[row.comment_id] = Number(row.total) || 0;
  }
  return buildThread(list, votes);
}

/** Public like total (no account needed). */
export async function fetchLikeTotal(articleId: string): Promise<number> {
  const { data } = await supabase().rpc("article_like_total", { p_article_id: articleId });
  return Number(data ?? 0) || 0;
}

type Result<T> = { ok: boolean; message?: string } & Partial<T>;

/** Signed-in actions. Throws an Error with a readable message when the server refuses. */
export async function commentAction<T extends object = object>(accessToken: string, action: string, payload: Record<string, unknown>): Promise<Result<T>> {
  const response = await siteRequest<Result<T>>("/api/mobile/comments", { method: "POST", accessToken, body: { action, ...payload }, source: `comments_${action}` });
  const data = response.data;
  if (isServerBehind(response.status, data?.message)) throw new Error(SERVER_BEHIND_MESSAGE);
  if (!response.ok || !data?.ok) throw new Error(data?.message ?? (response.status === 401 ? "Your session ended. Sign in again." : "That did not go through. Try again in a moment."));
  return data;
}

export async function fetchReaderState(accessToken: string, articleId: string, commentIds: string[]): Promise<ReaderState> {
  const data = await commentAction<ReaderState>(accessToken, "state", { articleId, commentIds: commentIds.slice(0, 200) });
  return { ownIds: data.ownIds ?? [], votedIds: data.votedIds ?? [], liked: data.liked === true, likes: data.likes ?? 0, canPost: data.canPost !== false };
}

// ---------------------------------------------------------------------------
// View counting: one view per reader per story per day (the database decides).
// Opened stories are queued on the phone and sent together, at most 20 at a
// time, so reading offline still counts once the phone is back online.
// ---------------------------------------------------------------------------
const VIEW_QUEUE = "view-queue";
const VIEWER_KEY = "viewer-key";
const MAX_BATCH = 20;
let memoryKey: string | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushing = false;

async function viewerKey(): Promise<string> {
  if (memoryKey) return memoryKey;
  const stored = await readJson<string | null>(VIEWER_KEY, null);
  memoryKey = typeof stored === "string" && /^[a-f0-9]{32}$/.test(stored) ? stored : newViewerKey();
  if (memoryKey !== stored) await writeJson(VIEWER_KEY, memoryKey);
  return memoryKey;
}

export function recordView(articleId: string, now = new Date()): void {
  if (!/^[0-9a-f-]{36}$/i.test(articleId)) return;
  const day = now.toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
  void (async () => {
    const queue = await readJson<string[]>(VIEW_QUEUE, []);
    await writeJson(VIEW_QUEUE, queueView(Array.isArray(queue) ? queue : [], articleId, day));
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = setTimeout(() => void flushViews(), 1500);
  })();
}

/** Send queued views. Safe to call any time (app start, back online); failures keep the queue. */
export async function flushViews(): Promise<void> {
  if (flushing) return;
  flushing = true;
  try {
    const queue = await readJson<string[]>(VIEW_QUEUE, []);
    if (!Array.isArray(queue) || queue.length === 0) return;
    const batch = queue.slice(0, MAX_BATCH);
    const articleIds = [...new Set(batch.map((entry) => entry.split("|")[0]))];
    const response = await siteRequest<{ recorded?: boolean }>("/api/news/view", { method: "POST", body: { viewerKey: await viewerKey(), articleIds }, source: "article_view", timeoutMs: 10_000 }).catch(() => null);
    // 400 means the batch can never succeed (e.g. a malformed id): drop it rather than retry forever.
    if (response && (response.ok || response.status === 400)) {
      const latest = await readJson<string[]>(VIEW_QUEUE, []);
      await writeJson(VIEW_QUEUE, (Array.isArray(latest) ? latest : []).filter((entry) => !batch.includes(entry)));
      if (queue.length > MAX_BATCH) setTimeout(() => void flushViews(), 2000);
    }
  } finally {
    flushing = false;
  }
}
