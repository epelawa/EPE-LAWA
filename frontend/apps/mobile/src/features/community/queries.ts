/**
 * Village Square queries. Reads the same public tables the website forum
 * reads — `forum_threads`, `forum_categories`, `forum_posts`, `profiles` (only
 * the publicly granted columns) — and writes only through the same trusted
 * RPCs/inserts the website uses (`forum_create_thread`, `forum_react_toggle`,
 * the `forum_posts` insert and `forum_reports`), so ownership, moderation and
 * rate limits stay enforced server-side by RLS.
 */
import { AppError } from "../../lib/errors";
import { rows, run, supabase } from "../../lib/supabase";
import type { ReportReason, SquareAuthor, SquareCategory, SquarePoll, SquarePost, SquareThread, SquareThreadDetail } from "./types";
import { REPORT_REASONS } from "./types";
import { cleanSearch, type SquareSort } from "./chat";
import { fetchReactionBreakdown, reactionTotal, setReaction, type ReactionKind, type ReactionSummary } from "./social";

export const SQUARE_PAGE_SIZE = 15;
export const TITLE_MIN = 3;
export const TITLE_MAX = 160;
export const BODY_MAX = 20_000;
export const NOTE_MAX = 1000;

export async function fetchSquareCategories(): Promise<SquareCategory[]> {
  return rows<SquareCategory>(
    "square_categories",
    supabase().from("forum_categories").select("id,slug,name,description").eq("is_active", true).order("sort_order").limit(50),
  );
}

export type SquareFeedOptions = {
  sort?: SquareSort;
  /** Title search; cleaned for ilike. */
  search?: string;
  /** Only these thread ids (the "Saved" filter). */
  ids?: string[];
};

export async function fetchSquareFeed(page = 0, categoryId: string | null = null, options: SquareFeedOptions = {}): Promise<SquareThread[]> {
  const from = Math.max(0, page) * SQUARE_PAGE_SIZE;
  if (options.ids && options.ids.length === 0) return [];
  let threads = supabase()
    .from("forum_threads")
    .select("id,slug,title,post_count,last_activity_at,state,is_pinned,category_id,created_at,author_id")
    .in("state", ["open", "locked"])
    .is("deleted_at", null);
  if (categoryId) threads = threads.eq("category_id", categoryId);
  if (options.ids) threads = threads.in("id", options.ids.slice(0, 100));
  const search = cleanSearch(options.search ?? "");
  if (search.length >= 2) threads = threads.ilike("title", `%${search}%`);
  const sort = options.sort ?? "active";
  // Pinned discussions stay on top of the default view only.
  if (sort === "active" && !search) threads = threads.order("is_pinned", { ascending: false });
  if (sort === "newest") threads = threads.order("created_at", { ascending: false });
  else if (sort === "replies") threads = threads.order("post_count", { ascending: false }).order("last_activity_at", { ascending: false, nullsFirst: false });
  else threads = threads.order("last_activity_at", { ascending: false, nullsFirst: false });
  const [threadRows, categories] = await Promise.all([
    rows<Omit<SquareThread, "category_label">>("square_feed", threads.order("id", { ascending: false }).range(from, from + SQUARE_PAGE_SIZE - 1)),
    rows<{ id: string; name: string }>("square_feed", supabase().from("forum_categories").select("id,name").eq("is_active", true).limit(50)),
  ]);
  const names = new Map(categories.map((row) => [row.id, row.name]));
  return threadRows.map((row) => ({ ...row, category_label: row.category_id ? names.get(row.category_id) ?? null : null }));
}

type ProfileRow = { user_id: string; handle: string | null; display_name: string | null; is_verified: boolean | null; verified_at: string | null; deleted_at: string | null; avatar_key: string | null };

function authorFrom(profile: ProfileRow | undefined): SquareAuthor {
  if (!profile || profile.deleted_at) return { name: "Community member", handle: null, verified: false, avatar_key: null };
  const verified = Boolean(profile.is_verified && profile.verified_at && new Date(profile.verified_at).getTime() <= Date.now());
  return { name: profile.display_name || profile.handle || "Community member", handle: profile.handle, verified, avatar_key: profile.avatar_key };
}

/** forum_reaction_counts returns jsonb `[{post_id, count}]`; anything else means zero. */
export function parseReactionCounts(value: unknown): Map<string, number> {
  const map = new Map<string, number>();
  if (!Array.isArray(value)) return map;
  for (const row of value as { post_id?: unknown; count?: unknown }[]) {
    if (typeof row?.post_id === "string" && typeof row.count === "number") map.set(row.post_id, row.count);
  }
  return map;
}

export async function fetchThreadBySlug(slug: string): Promise<SquareThreadDetail | null> {
  const clean = slug.trim().slice(0, 160);
  if (!clean) return null;
  const thread = await run<{ id: string; slug: string; title: string; state: "open" | "locked"; created_at: string | null; category_id: string | null }>(
    "square_thread",
    supabase().from("forum_threads").select("id,slug,title,state,created_at,category_id").eq("slug", clean).in("state", ["open", "locked"]).is("deleted_at", null).maybeSingle(),
  );
  if (!thread) return null;

  const [posts, category] = await Promise.all([
    rows<{ id: string; author_id: string | null; body: string; state: string | null; created_at: string }>(
      "square_thread",
      supabase().from("forum_posts").select("id,author_id,body,state,created_at").eq("thread_id", thread.id).order("created_at").limit(200),
    ),
    thread.category_id
      ? run<{ name: string }>("square_thread", supabase().from("forum_categories").select("name").eq("id", thread.category_id).maybeSingle())
      : Promise.resolve(null),
  ]);

  const authorIds = [...new Set(posts.map((row) => row.author_id).filter((id): id is string => Boolean(id)))];
  const postIds = posts.map((row) => row.id);
  const [profiles, reactions] = await Promise.all([
    authorIds.length
      ? rows<ProfileRow>(
          "square_profiles",
          supabase().from("profiles").select("user_id,handle,display_name,is_verified,verified_at,deleted_at,avatar_key").in("user_id", authorIds),
        )
      : Promise.resolve([] as ProfileRow[]),
    // Per-kind reaction counts plus the member's own reaction (counts only for guests).
    fetchReactionBreakdown(postIds).catch(() => new Map<string, ReactionSummary>()),
  ]);
  const profileById = new Map(profiles.map((profile) => [profile.user_id, profile]));

  return {
    id: thread.id,
    slug: thread.slug,
    title: thread.title,
    state: thread.state,
    created_at: thread.created_at,
    category_label: category?.name ?? null,
    posts: posts.map((row) => ({
      id: row.id,
      author_id: row.author_id,
      body: row.body,
      created_at: row.created_at,
      removed: row.state === "deleted",
      author: authorFrom(row.author_id ? profileById.get(row.author_id) : undefined),
      reactions: reactionTotal(reactions.get(row.id)),
      reaction: reactions.get(row.id) ?? { counts: {}, mine: null },
    })),
  };
}

/** Replies go through the same insert the website uses; RLS enforces auth, membership, bans and open threads. */
export async function replyToThread(threadId: string, userId: string, body: string): Promise<void> {
  const trimmed = body.trim();
  if (!trimmed) throw new AppError("invalid", "square_reply", { serverMessage: "Write a reply first." });
  if (trimmed.length > BODY_MAX) throw new AppError("invalid", "square_reply", { serverMessage: "Replies can be up to 20,000 characters." });
  try {
    await run("square_reply", supabase().from("forum_posts").insert({ thread_id: threadId, author_id: userId, body: trimmed }));
  } catch (error) {
    if (error instanceof AppError && (error.kind === "forbidden" || error.kind === "invalid")) {
      throw new AppError(error.kind, "square_reply", {
        code: error.code,
        serverMessage: "Your reply could not be posted. The thread may be locked or your membership may be inactive.",
      });
    }
    throw error;
  }
}

/** The database derives ownership from auth.uid(); clients cannot nominate an author. */
export async function deleteOwnPost(postId: string): Promise<void> {
  if (!postId) throw new AppError("invalid", "square_delete", { serverMessage: "That message could not be deleted." });
  await run("square_delete", supabase().rpc("forum_member_post_delete", { p_post_id: postId }));
}

/** New threads go through the existing trusted RPC (rate limits live server-side). Returns the new slug. */
export async function createThread(categoryId: string, title: string, body: string, poll: PollDraft | null = null): Promise<string> {
  const cleanTitle = title.trim();
  const cleanBody = body.trim();
  if (cleanTitle.length < TITLE_MIN || cleanTitle.length > TITLE_MAX || !cleanBody || cleanBody.length > BODY_MAX) {
    throw new AppError("invalid", "square_create", { serverMessage: "Add a title of 3–160 characters and some text for your post." });
  }
  const pollProblem = poll ? validatePoll(poll) : null;
  if (pollProblem) throw new AppError("invalid", "square_create", { serverMessage: pollProblem });
  const pollQuestion = poll?.question.trim() ?? "";
  const pollOptions = poll ? poll.options.map((o) => o.trim()).filter(Boolean) : [];
  let threadId: string | null;
  try {
    threadId = await run<string>(
      "square_create",
      supabase().rpc("forum_create_thread", {
        p_category_id: categoryId,
        p_title: cleanTitle,
        p_body: cleanBody,
        p_poll_question: pollQuestion || null,
        p_poll_options: pollQuestion ? pollOptions : null,
        p_poll_closes_at: null,
      }),
    );
  } catch (error) {
    if (error instanceof AppError && (error.kind === "forbidden" || error.kind === "invalid")) {
      throw new AppError(error.kind, "square_create", {
        code: error.code,
        serverMessage: "The discussion could not be created. Your account may need an active member profile.",
      });
    }
    throw error;
  }
  if (typeof threadId !== "string") throw new AppError("server", "square_create");
  const created = await run<{ slug: string }>("square_create", supabase().from("forum_threads").select("slug").eq("id", threadId).maybeSingle());
  return created?.slug ?? "";
}

/**
 * Sets the member's one reaction on a post (👍 ❤️ 😂 💡 😢 🙏); the same kind again,
 * or null, removes it. Uses the website's rpc("forum_react_set") and returns the
 * fresh per-kind summary from the database.
 */
export async function reactToPost(postId: string, kind: ReactionKind | null): Promise<ReactionSummary> {
  return setReaction(postId, kind);
}

export function isReportReason(value: string): value is ReportReason {
  return REPORT_REASONS.some((reason) => reason.value === value);
}

/** Reports use the website's reason list; a second report of the same post is a friendly no-op. */
export async function reportPost(postId: string, userId: string, reason: ReportReason, note = ""): Promise<void> {
  const cleanNote = note.trim();
  if (!isReportReason(reason)) throw new AppError("invalid", "square_report", { serverMessage: "Choose a reason for the report." });
  if (cleanNote.length > NOTE_MAX) throw new AppError("invalid", "square_report", { serverMessage: "Keep the note under 1,000 characters." });
  try {
    await run(
      "square_report",
      supabase().from("forum_reports").insert({ post_id: postId, reporter_id: userId, reason, note: cleanNote || null }),
    );
  } catch (error) {
    if (error instanceof AppError && error.kind === "conflict") {
      throw new AppError("conflict", "square_report", { code: "23505", serverMessage: "You have already reported this post." });
    }
    if (error instanceof AppError && error.kind === "forbidden") {
      throw new AppError("forbidden", "square_report", { serverMessage: "Active member access is required to report posts." });
    }
    throw error;
  }
}

export type PollDraft = { question: string; options: string[] };

/** Same limits as the website: 3–300 char question, 2–10 distinct options of ≤120 chars. */
export function validatePoll(poll: PollDraft): string | null {
  const question = poll.question.trim();
  const options = poll.options.map((o) => o.trim()).filter(Boolean);
  if (!question && !options.length) return null;
  if (question.length < 3 || question.length > 300) return "A poll question needs 3–300 characters.";
  if (options.length < 2 || options.length > 10) return "A poll needs 2–10 options.";
  if (options.some((o) => o.length > 120)) return "Keep each poll option under 120 characters.";
  if (new Set(options.map((o) => o.toLocaleLowerCase())).size !== options.length) return "Poll options must all be different.";
  return null;
}

/** One post by id — used when realtime announces a new reply, so the phone never refetches the whole thread. */
export async function fetchPostById(postId: string): Promise<SquarePost | null> {
  const row = await run<{ id: string; author_id: string | null; body: string; state: string | null; created_at: string; thread_id: string }>(
    "square_live",
    supabase().from("forum_posts").select("id,author_id,body,state,created_at,thread_id").eq("id", postId).maybeSingle(),
  );
  if (!row) return null;
  const profile = row.author_id
    ? await run<ProfileRow>("square_live", supabase().from("profiles").select("user_id,handle,display_name,is_verified,verified_at,deleted_at,avatar_key").eq("user_id", row.author_id).maybeSingle()).catch(() => null)
    : null;
  return { id: row.id, author_id: row.author_id, body: row.body, created_at: row.created_at, removed: row.state === "deleted", author: authorFrom(profile ?? undefined), reactions: 0 };
}

/** The thread's poll with totals (ballots stay private) and the member's own choice. */
export async function fetchPoll(threadId: string, userId: string | null): Promise<SquarePoll | null> {
  const poll = await run<{ id: string; question: string; closes_at: string | null }>(
    "square_poll",
    supabase().from("forum_polls").select("id,question,closes_at").eq("thread_id", threadId).maybeSingle(),
  );
  if (!poll) return null;
  const [options, results, mine] = await Promise.all([
    rows<{ id: string; label: string; sort_order: number }>("square_poll", supabase().from("forum_poll_options").select("id,label,sort_order").eq("poll_id", poll.id).order("sort_order")),
    rows<{ option_id: string; vote_count: number }>("square_poll", supabase().from("forum_poll_results").select("option_id,vote_count").eq("poll_id", poll.id)).catch(() => []),
    userId
      ? rows<{ option_id: string }>("square_poll", supabase().from("forum_poll_votes").select("option_id").eq("poll_id", poll.id).eq("voter_id", userId)).catch(() => [])
      : Promise.resolve([] as { option_id: string }[]),
  ]);
  const counts = new Map(results.map((r) => [r.option_id, r.vote_count]));
  return {
    id: poll.id,
    question: poll.question,
    closes_at: poll.closes_at,
    options: options.map((o) => ({ id: o.id, label: o.label, votes: counts.get(o.id) ?? 0 })),
    myChoice: mine[0]?.option_id ?? null,
  };
}

export async function voteInPoll(pollId: string, optionId: string): Promise<void> {
  try {
    await run("square_vote", supabase().rpc("forum_vote", { p_poll_id: pollId, p_option_id: optionId }));
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (error instanceof AppError && /already_voted/.test(`${error.code ?? ""} ${message}`)) {
      throw new AppError("conflict", "square_vote", { serverMessage: "You have already voted in this poll." });
    }
    if (error instanceof AppError && error.kind !== "offline" && error.kind !== "timeout") {
      throw new AppError(error.kind, "square_vote", { serverMessage: "Your vote could not be recorded. The poll may be closed or your membership may be inactive." });
    }
    throw error;
  }
}

/** Thread ids with replies the member hasn't read (website's own tracking). Signed-in only. */
/** Plain array (not a Set): query data must stay JSON-safe for the offline snapshot. */
export async function fetchUnreadThreadIds(limit = 60): Promise<string[]> {
  const data = await run<unknown>("square_unread", supabase().rpc("forum_unread_threads", { p_limit: limit }));
  const ids = new Set<string>();
  if (Array.isArray(data)) {
    for (const item of data) {
      if (typeof item === "string") ids.add(item);
      else if (item && typeof item === "object") {
        const value = Object.values(item as Record<string, unknown>)[0];
        if (typeof value === "string") ids.add(value);
      }
    }
  }
  return [...ids];
}

/** Same marker the website's read-ping sets; failures are silent (it's only a dot). */
export async function markThreadRead(threadId: string): Promise<void> {
  await run("square_read", supabase().rpc("forum_thread_read_mark", { p_thread_id: threadId })).catch(() => undefined);
}
