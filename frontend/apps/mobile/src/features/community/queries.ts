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
import type { ReportReason, SquareAuthor, SquareCategory, SquareThread, SquareThreadDetail } from "./types";
import { REPORT_REASONS } from "./types";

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

export async function fetchSquareFeed(page = 0, categoryId: string | null = null): Promise<SquareThread[]> {
  const from = Math.max(0, page) * SQUARE_PAGE_SIZE;
  let threads = supabase()
    .from("forum_threads")
    .select("id,slug,title,post_count,last_activity_at,state,is_pinned,category_id")
    .in("state", ["open", "locked"])
    .is("deleted_at", null);
  if (categoryId) threads = threads.eq("category_id", categoryId);
  const [threadRows, categories] = await Promise.all([
    rows<Omit<SquareThread, "category_label">>(
      "square_feed",
      threads
        .order("is_pinned", { ascending: false })
        .order("last_activity_at", { ascending: false, nullsFirst: false })
        .order("id", { ascending: false })
        .range(from, from + SQUARE_PAGE_SIZE - 1),
    ),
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
    // Reaction totals come from the website's public aggregate RPC.
    postIds.length ? run<unknown>("square_reactions", supabase().rpc("forum_reaction_counts", { p_post_ids: postIds })) : Promise.resolve([]),
  ]);
  const profileById = new Map(profiles.map((profile) => [profile.user_id, profile]));
  const reactionMap = parseReactionCounts(reactions);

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
      reactions: reactionMap.get(row.id) ?? 0,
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

/** New threads go through the existing trusted RPC (rate limits live server-side). Returns the new slug. */
export async function createThread(categoryId: string, title: string, body: string): Promise<string> {
  const cleanTitle = title.trim();
  const cleanBody = body.trim();
  if (cleanTitle.length < TITLE_MIN || cleanTitle.length > TITLE_MAX || !cleanBody || cleanBody.length > BODY_MAX) {
    throw new AppError("invalid", "square_create", { serverMessage: "Add a title of 3–160 characters and some text for your post." });
  }
  let threadId: string | null;
  try {
    threadId = await run<string>(
      "square_create",
      supabase().rpc("forum_create_thread", { p_category_id: categoryId, p_title: cleanTitle, p_body: cleanBody }),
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

/** Toggle the member's reaction; returns the new total from the database. */
export async function toggleReaction(postId: string): Promise<number | null> {
  const count = await run<number>("square_react", supabase().rpc("forum_react_toggle", { p_post_id: postId }));
  return typeof count === "number" ? count : null;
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
