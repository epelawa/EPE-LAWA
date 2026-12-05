/**
 * Blocking in the Village Square (public.member_blocks, owner-only under RLS).
 * A block is private: the other member is never told. Their discussions and
 * messages are hidden for the blocker only; reports remain the moderators' route.
 */
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { readJson, writeJson } from "../../lib/storage";
import { useAuth } from "../../stores/auth";
import { AppError } from "../../lib/errors";
import { rows, run, supabase } from "../../lib/supabase";

export const BLOCKS_QUERY_KEY = ["square", "blocks"] as const;

export type BlockedMember = { id: string; name: string; handle: string | null; blocked_at: string };

const CACHE_FILE = "square-blocks.v1";
type BlockCache = { userId: string | null; ids: string[] };

/**
 * Ids of members this person has blocked. The last good list is kept on the
 * phone, so a failed lookup (offline, weak signal) never shows blocked
 * members again; with no copy at all the error is passed on and retried.
 */
export async function fetchBlockedIds(userId: string): Promise<string[]> {
  try {
    const list = await rows<{ blocked_id: string }>("square_blocks", supabase().from("member_blocks").select("blocked_id").limit(500));
    const ids = list.map((row) => row.blocked_id).filter((id) => typeof id === "string");
    void writeJson(CACHE_FILE, { userId, ids } satisfies BlockCache).catch(() => undefined);
    return ids;
  } catch (error) {
    const cached = await readJson<BlockCache>(CACHE_FILE, { userId: null, ids: [] }).catch(() => null);
    if (cached && cached.userId === userId && Array.isArray(cached.ids)) return cached.ids.filter((id) => typeof id === "string");
    throw error;
  }
}

/**
 * Apply a block or unblock to the query cache and the phone copy at once, so a
 * failed refetch afterwards can never fall back to an older list.
 */
function applyChange(client: QueryClient, userId: string, change: (ids: string[]) => string[]): void {
  const next = client.setQueryData<string[]>([...BLOCKS_QUERY_KEY, userId], (old) => change(old ?? []));
  if (next) void writeJson(CACHE_FILE, { userId, ids: next } satisfies BlockCache).catch(() => undefined);
}

/** Put a new block into effect at once (no wait for the refetch). */
export function rememberBlock(client: QueryClient, userId: string, memberId: string): void {
  applyChange(client, userId, (ids) => (ids.includes(memberId) ? ids : [...ids, memberId]));
}

/** Take an unblock into effect at once. */
export function forgetBlock(client: QueryClient, userId: string, memberId: string): void {
  applyChange(client, userId, (ids) => ids.filter((id) => id !== memberId));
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

/**
 * The signed-in member's block list, plus whether it is known yet. Screens wait for
 * `ready` before showing other members' posts, so a blocked member never flashes up
 * while the list loads. A guest has no list, so is ready at once. If the lookup fails
 * with no copy on the phone, the screen still opens (ready) and it is retried.
 */
export function useBlockList(): { ids: ReadonlySet<string>; ready: boolean } {
  const userId = useAuth((s) => s.session?.user.id ?? null);
  const query = useQuery({
    queryKey: [...BLOCKS_QUERY_KEY, userId],
    queryFn: () => fetchBlockedIds(userId as string),
    enabled: Boolean(userId),
    staleTime: 5 * 60_000,
    // Runs even with no connection, so the copy saved on the phone is read at once
    // (a failed lookup with no copy still ends as an error, and the screen opens).
    networkMode: "always",
    // Always looked up again when the connection returns, even with Data Saver on.
    refetchOnReconnect: true,
    select: (ids: string[]) => new Set(ids),
  });
  return { ids: userId && query.data ? query.data : EMPTY, ready: !userId || query.data !== undefined || query.isError };
}

/** The signed-in member's block list as a Set; empty for guests or while loading. */
export function useBlockedIds(): ReadonlySet<string> {
  return useBlockList().ids;
}

const EMPTY: ReadonlySet<string> = new Set();
