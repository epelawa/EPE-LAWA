/**
 * Village Square queries (master prompt Part 8). Reads the same public tables
 * the website forum reads — `forum_threads`, `forum_categories`, `forum_posts`,
 * `profiles` — and writes only through the existing trusted RPCs/inserts the
 * website uses (`forum_create_thread`, `forum_react_toggle`, `forum_reports`),
 * so ownership, moderation and rate limits stay enforced server-side by RLS.
 */
import { supabase } from "../../lib/supabase";
import type { SquareCategory, SquareThread, SquareThreadDetail } from "./types";

export const SQUARE_PAGE_SIZE = 15;

export async function fetchSquareCategories(): Promise<SquareCategory[]> {
  const { data, error } = await supabase()
    .from("forum_categories")
    .select("id,slug,name")
    .eq("is_active", true)
    .order("sort_order")
    .limit(50);
  if (error) throw new Error(`square_categories_failed:${error.code ?? "unknown"}`);
  return (data ?? []) as SquareCategory[];
}

export async function fetchSquareFeed(page = 0): Promise<SquareThread[]> {
  const from = Math.max(0, page) * SQUARE_PAGE_SIZE;
  const [threads, categories] = await Promise.all([
    supabase()
      .from("forum_threads")
      .select("id,slug,title,post_count,last_activity_at,state,is_pinned,category_id")
      .in("state", ["open", "locked"])
      .is("deleted_at", null)
      .order("last_activity_at", { ascending: false, nullsFirst: false })
      .order("id", { ascending: false })
      .range(from, from + SQUARE_PAGE_SIZE - 1),
    supabase().from("forum_categories").select("id,name").eq("is_active", true).limit(50),
  ]);
  if (threads.error) throw new Error(`square_feed_failed:${threads.error.code ?? "unknown"}`);
  if (categories.error) throw new Error(`square_feed_failed:${categories.error.code ?? "unknown"}`);
  const names = new Map(
    ((categories.data ?? []) as { id: string; name: string }[]).map((row) => [row.id, row.name]),
  );
  return ((threads.data ?? []) as (Omit<SquareThread, "category_label"> & { category_id: string | null })[]).map(
    (row) => ({
      id: row.id,
      slug: row.slug,
      title: row.title,
      post_count: row.post_count,
      last_activity_at: row.last_activity_at,
      state: row.state,
      is_pinned: row.is_pinned,
      category_label: row.category_id ? names.get(row.category_id) ?? null : null,
    }),
  );
}

export async function fetchThreadBySlug(slug: string): Promise<SquareThreadDetail | null> {
  const clean = slug.trim().slice(0, 120);
  if (!clean) return null;
  const { data: thread, error } = await supabase()
    .from("forum_threads")
    .select("id,slug,title,state,created_at,category_id")
    .eq("slug", clean)
    .maybeSingle();
  if (error) throw new Error(`square_thread_failed:${error.code ?? "unknown"}`);
  if (!thread) return null;

  const { data: posts, error: postsError } = await supabase()
    .from("forum_posts")
    .select("id,author_id,body,state,created_at")
    .eq("thread_id", thread.id)
    .order("created_at")
    .limit(100);
  if (postsError) throw new Error(`square_thread_failed:${postsError.code ?? "unknown"}`);

  const rows = (posts ?? []) as { id: string; author_id: string; body: string; created_at: string }[];
  const authorIds = [...new Set(rows.map((row) => row.author_id).filter(Boolean))];
  const { data: profiles } = authorIds.length
    ? await supabase().from("profiles").select("user_id,handle,display_name,deleted_at").in("user_id", authorIds)
    : { data: [] as { user_id: string; handle: string; display_name: string; deleted_at: string | null }[] };
  const profileById = new Map(
    ((profiles ?? []) as { user_id: string; handle: string; display_name: string; deleted_at: string | null }[]).map(
      (profile) => [profile.user_id, profile],
    ),
  );

  // Reaction totals come from the website's public aggregate RPC; a failure
  // leaves reactions at zero rather than inventing numbers.
  const reactionMap = new Map<string, number>();
  const postIds = rows.map((row) => row.id);
  if (postIds.length) {
    try {
      const { data: reactionRows, error: reactionError } = await supabase().rpc("forum_reaction_counts", {
        p_post_ids: postIds,
      });
      if (!reactionError && Array.isArray(reactionRows)) {
        for (const row of reactionRows as { post_id?: string; count?: number }[]) {
          if (typeof row?.post_id === "string" && typeof row.count === "number") reactionMap.set(row.post_id, row.count);
        }
      }
    } catch {
      /* reactions stay at zero */
    }
  }

  let categoryLabel: string | null = null;
  if (thread.category_id) {
    const { data: category } = await supabase()
      .from("forum_categories")
      .select("name")
      .eq("id", thread.category_id)
      .maybeSingle();
    categoryLabel = (category as { name: string } | null)?.name ?? null;
  }

  return {
    id: thread.id,
    slug: thread.slug,
    title: thread.title,
    state: thread.state,
    created_at: thread.created_at,
    category_label: categoryLabel,
    posts: rows.map((row) => {
      const profile = profileById.get(row.author_id);
      return {
        id: row.id,
        author_id: row.author_id,
        body: row.body,
        created_at: row.created_at,
        author_name: profile && !profile.deleted_at ? profile.display_name || profile.handle : "Community member",
        reactions: reactionMap.get(row.id) ?? 0,
      };
    }),
  };
}

/** Replies go through the same insert the website uses; RLS enforces auth + moderation. */
export async function replyToThread(threadId: string, userId: string, body: string): Promise<void> {
  const trimmed = body.trim().slice(0, 4000);
  if (!trimmed) throw new Error("square_reply_empty");
  const { error } = await supabase()
    .from("forum_posts")
    .insert({ thread_id: threadId, author_id: userId, body: trimmed });
  if (error) throw new Error(`square_reply_failed:${error.code ?? "unknown"}`);
}

/** New threads go through the existing trusted RPC (rate limits live server-side). */
export async function createThread(categoryId: string, title: string, body: string): Promise<string> {
  const cleanTitle = title.trim().slice(0, 140);
  const cleanBody = body.trim().slice(0, 8000);
  if (!cleanTitle || !cleanBody) throw new Error("square_thread_empty");
  const { data, error } = await supabase().rpc("forum_create_thread", {
    p_category_id: categoryId,
    p_title: cleanTitle,
    p_body: cleanBody,
  });
  if (error) throw new Error(`square_create_failed:${error.code ?? "unknown"}`);
  return typeof data === "string" ? data : "";
}

export async function toggleReaction(postId: string): Promise<void> {
  const { error } = await supabase().rpc("forum_react_toggle", { p_post_id: postId });
  if (error) throw new Error(`square_react_failed:${error.code ?? "unknown"}`);
}

export async function reportPost(postId: string, userId: string, reason: string): Promise<void> {
  const trimmed = reason.trim().slice(0, 500);
  if (!trimmed) throw new Error("square_report_empty");
  const { error } = await supabase().from("forum_reports").insert({
    post_id: postId,
    reporter_id: userId,
    reason: trimmed,
  });
  if (error) throw new Error(`square_report_failed:${error.code ?? "unknown"}`);
}
