/**
 * Blocking in the Village Square (public.member_blocks, owner-only under RLS).
 * A block is private: the other member is never told. Their discussions and
 * messages are hidden for the blocker only; reports remain the moderators' route.
 */
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../../stores/auth";
import { AppError } from "../../lib/errors";
import { rows, run, supabase } from "../../lib/supabase";

export const BLOCKS_QUERY_KEY = ["square", "blocks"] as const;

export type BlockedMember = { id: string; name: string; handle: string | null; blocked_at: string };

/** Ids of members this person has blocked (empty for guests). */
export async function fetchBlockedIds(): Promise<string[]> {
  const list = await rows<{ blocked_id: string }>("square_blocks", supabase().from("member_blocks").select("blocked_id").limit(500));
  return list.map((row) => row.blocked_id).filter((id) => typeof id === "string");
}

/** Blocked members with names, for Account → Blocked members. */
export async function fetchBlockedMembers(): Promise<BlockedMember[]> {
  const list = await rows<{ blocked_id: string; created_at: string }>(
    "square_blocks",
    supabase().from("member_blocks").select("blocked_id,created_at").order("created_at", { ascending: false }).limit(500),
  );
  if (!list.length) return [];
  const profiles = await rows<{ user_id: string; handle: string | null; display_name: string | null }>(
    "square_blocks",
    supabase().from("profiles").select("user_id,handle,display_name").in("user_id", list.map((row) => row.blocked_id).slice(0, 500)),
  ).catch(() => []);
  const byId = new Map(profiles.map((profile) => [profile.user_id, profile]));
  return list.map((row) => {
    const profile = byId.get(row.blocked_id);
    return { id: row.blocked_id, name: profile?.display_name || (profile?.handle ? `@${profile.handle}` : "Former member"), handle: profile?.handle ?? null, blocked_at: row.created_at };
  });
}

export async function blockMember(userId: string, memberId: string): Promise<void> {
  if (!memberId || memberId === userId) throw new AppError("invalid", "square_block", { serverMessage: "You can't block yourself." });
  try {
    await run("square_block", supabase().from("member_blocks").insert({ blocker_id: userId, blocked_id: memberId }));
  } catch (error) {
    // Already blocked: the goal is reached.
    if (error instanceof AppError && error.kind === "conflict") return;
    throw error;
  }
}

export async function unblockMember(memberId: string): Promise<void> {
  await run("square_unblock", supabase().from("member_blocks").delete().eq("blocked_id", memberId));
}

/** Hide blocked members' messages: they become a quiet placeholder, never shown. */
export function markBlocked<T extends { author_id: string | null }>(posts: T[], blocked: ReadonlySet<string>): (T & { blocked?: boolean })[] {
  if (!blocked.size) return posts;
  return posts.map((post) => (post.author_id && blocked.has(post.author_id) ? { ...post, blocked: true } : post));
}

/** Drop discussions started by blocked members from the feed. */
export function withoutBlocked<T extends { author_id?: string | null }>(threads: T[], blocked: ReadonlySet<string>): T[] {
  if (!blocked.size) return threads;
  return threads.filter((thread) => !(thread.author_id && blocked.has(thread.author_id)));
}

/** The signed-in member's block list as a Set; empty for guests or while loading. */
export function useBlockedIds(): ReadonlySet<string> {
  const userId = useAuth((s) => s.session?.user.id ?? null);
  const query = useQuery({
    queryKey: [...BLOCKS_QUERY_KEY, userId],
    queryFn: fetchBlockedIds,
    enabled: Boolean(userId),
    staleTime: 5 * 60_000,
    select: (ids: string[]) => new Set(ids),
  });
  return userId && query.data ? query.data : EMPTY;
}

const EMPTY: ReadonlySet<string> = new Set();
