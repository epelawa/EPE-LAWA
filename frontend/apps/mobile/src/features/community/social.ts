/**
 * Members, follows, private messages and reactions for the app. Everything goes
 * through the same database functions the website uses (member_profile_card,
 * member_follow_toggle, dm_*, forum_react_set), so blocks, message settings,
 * rate limits and moderation are enforced server-side for both.
 */
import { AppError } from "../../lib/errors";
import { rows, run, supabase } from "../../lib/supabase";

// ---- Reactions --------------------------------------------------------------

export const REACTION_KINDS = [
  { kind: "support", emoji: "👍", label: "Support" },
  { kind: "love", emoji: "❤️", label: "Love" },
  { kind: "laugh", emoji: "😂", label: "Haha" },
  { kind: "insightful", emoji: "💡", label: "Insightful" },
  { kind: "sad", emoji: "😢", label: "Sad" },
  { kind: "thanks", emoji: "🙏", label: "Thanks" },
] as const;

export type ReactionKind = (typeof REACTION_KINDS)[number]["kind"];
export type ReactionSummary = { counts: Partial<Record<ReactionKind, number>>; mine: ReactionKind | null };
export const EMPTY_REACTIONS: ReactionSummary = { counts: {}, mine: null };

export function isReactionKind(value: unknown): value is ReactionKind {
  return typeof value === "string" && REACTION_KINDS.some((entry) => entry.kind === value);
}

export function parseReactionSummary(raw: unknown): ReactionSummary & { post_id: string | null } {
  const value = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const source = (value.counts && typeof value.counts === "object" ? value.counts : {}) as Record<string, unknown>;
  const counts: Partial<Record<ReactionKind, number>> = {};
  for (const entry of REACTION_KINDS) {
    const n = Number(source[entry.kind] ?? 0);
    if (Number.isFinite(n) && n > 0) counts[entry.kind] = Math.floor(n);
  }
  return { post_id: typeof value.post_id === "string" ? value.post_id : null, counts, mine: isReactionKind(value.mine) ? value.mine : null };
}

export function reactionTotal(summary: ReactionSummary | undefined): number {
  if (!summary) return 0;
  return Object.values(summary.counts).reduce<number>((sum, n) => sum + (n ?? 0), 0);
}

/** The emojis to show beside a count: the most used first, at most three. */
export function topReactions(summary: ReactionSummary | undefined, max = 3): string[] {
  if (!summary) return [];
  return REACTION_KINDS.filter((entry) => (summary.counts[entry.kind] ?? 0) > 0)
    .sort((a, b) => (summary.counts[b.kind] ?? 0) - (summary.counts[a.kind] ?? 0))
    .slice(0, max)
    .map((entry) => entry.emoji);
}

/** Optimistic local change: one reaction per member, tapping the same one removes it. */
export function applyReaction(summary: ReactionSummary, kind: ReactionKind | null): ReactionSummary {
  const counts = { ...summary.counts };
  if (summary.mine) counts[summary.mine] = Math.max(0, (counts[summary.mine] ?? 0) - 1);
  const next = kind && kind !== summary.mine ? kind : null;
  if (next) counts[next] = (counts[next] ?? 0) + 1;
  for (const key of Object.keys(counts) as ReactionKind[]) if (!counts[key]) delete counts[key];
  return { counts, mine: next };
}

/** Breakdown for many posts in one call (anonymous visitors get counts only). */
export async function fetchReactionBreakdown(postIds: string[]): Promise<Map<string, ReactionSummary>> {
  const map = new Map<string, ReactionSummary>();
  if (!postIds.length) return map;
  const data = await run<unknown>("square_reactions", supabase().rpc("forum_reaction_breakdown", { p_post_ids: postIds.slice(0, 200) }));
  if (Array.isArray(data)) {
    for (const item of data) {
      const parsed = parseReactionSummary(item);
      if (parsed.post_id) map.set(parsed.post_id, { counts: parsed.counts, mine: parsed.mine });
    }
  }
  return map;
}

/** Sets (or, with the same kind / null, clears) the member's reaction; returns the fresh summary. */
export async function setReaction(postId: string, kind: ReactionKind | null): Promise<ReactionSummary> {
  const data = await run<unknown>("square_react", supabase().rpc("forum_react_set", { p_post_id: postId, p_kind: kind }));
  const parsed = parseReactionSummary(data);
  return { counts: parsed.counts, mine: parsed.mine };
}

// ---- Member profiles and follows ---------------------------------------------

export type MessagePolicy = "everyone" | "following" | "nobody";
export const MESSAGE_POLICIES: { value: MessagePolicy; label: string; hint: string }[] = [
  { value: "everyone", label: "Everyone", hint: "Any member can start a conversation with you." },
  { value: "following", label: "People I follow", hint: "Only members you follow can message you first." },
  { value: "nobody", label: "Nobody", hint: "No new conversations. Existing ones stay readable." },
];

export type MemberCard = {
  user_id: string;
  handle: string;
  display_name: string;
  avatar_key: string | null;
  bio: string | null;
  verified: boolean;
  joined_at: string | null;
  followers: number;
  following: number;
  threads: number;
  posts: number;
  answers: number;
  is_self: boolean;
  viewer_follows: boolean;
  follows_viewer: boolean;
  viewer_blocked: boolean;
  message_block: string | null;
  message_policy: MessagePolicy | null;
};

const HANDLE = /^[a-z0-9_]{3,24}$/;

export function cleanHandle(raw: string | null | undefined): string | null {
  const value = (raw ?? "").trim().replace(/^@/, "").toLowerCase();
  return HANDLE.test(value) ? value : null;
}

function count(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export function parseMemberCard(raw: unknown): MemberCard | null {
  if (!raw || typeof raw !== "object") return null;
  const v = raw as Record<string, unknown>;
  if (typeof v.user_id !== "string" || typeof v.handle !== "string") return null;
  const policy = v.message_policy;
  return {
    user_id: v.user_id,
    handle: v.handle,
    display_name: typeof v.display_name === "string" && v.display_name.trim() ? v.display_name.trim() : `@${v.handle}`,
    avatar_key: typeof v.avatar_key === "string" ? v.avatar_key : null,
    bio: typeof v.bio === "string" && v.bio.trim() ? v.bio.trim() : null,
    verified: v.verified === true,
    joined_at: typeof v.joined_at === "string" ? v.joined_at : null,
    followers: count(v.followers),
    following: count(v.following),
    threads: count(v.threads),
    posts: count(v.posts),
    answers: count(v.answers),
    is_self: v.is_self === true,
    viewer_follows: v.viewer_follows === true,
    follows_viewer: v.follows_viewer === true,
    viewer_blocked: v.viewer_blocked === true,
    message_block: typeof v.message_block === "string" ? v.message_block : null,
    message_policy: policy === "everyone" || policy === "following" || policy === "nobody" ? policy : null,
  };
}

export async function fetchMemberCard(handle: string): Promise<MemberCard | null> {
  const clean = cleanHandle(handle);
  if (!clean) return null;
  return parseMemberCard(await run<unknown>("member_profile", supabase().rpc("member_profile_card", { p_handle: clean })));
}

export type MemberThread = { id: string; slug: string; title: string; post_count: number | null; last_activity_at: string | null; solved_post_id: string | null };

export async function fetchMemberThreads(userId: string, limit = 20): Promise<MemberThread[]> {
  return rows<MemberThread>(
    "member_threads",
    supabase().from("forum_threads").select("id,slug,title,post_count,last_activity_at,solved_post_id").eq("author_id", userId)
      .in("state", ["open", "locked"]).is("deleted_at", null).order("last_activity_at", { ascending: false, nullsFirst: false }).limit(limit),
  );
}

export type FollowRow = { user_id: string; handle: string; display_name: string; avatar_key: string | null; verified: boolean; followed_at: string; viewer_follows: boolean };

export async function fetchFollowList(userId: string, direction: "followers" | "following", page = 0, size = 50): Promise<FollowRow[]> {
  return rows<FollowRow>(
    "member_follows",
    supabase().rpc("member_follow_list", { p_user_id: userId, p_direction: direction, p_limit: size, p_offset: Math.max(0, page) * size }),
  );
}

export const FOLLOW_ERROR_COPY: Record<string, string> = {
  not_authenticated: "Sign in to follow members.",
  member_profile_required: "Finish your member profile to follow members.",
  cannot_follow_self: "You can't follow yourself.",
  member_not_found: "This member is no longer available.",
  member_blocked: "You can't follow this member.",
  follow_limit: "You follow the maximum number of members.",
  rate_limited: "You're following people too quickly. Try again later.",
};

/** Raw database error text, for mapping our own error codes to plain language. */
function rpcMessage(error: { message?: string | null } | null): string {
  return (error?.message ?? "").trim();
}

/** Follows or unfollows; resolves to whether the member now follows them. */
export async function toggleFollow(userId: string): Promise<boolean> {
  const { data, error } = await supabase().rpc("member_follow_toggle", { p_user_id: userId });
  if (error) throw new AppError("invalid", "member_follow", { code: rpcMessage(error), serverMessage: FOLLOW_ERROR_COPY[rpcMessage(error)] ?? "That could not be done. Try again." });
  return data === true;
}

export async function setMessagePolicy(policy: MessagePolicy): Promise<void> {
  const { error } = await supabase().rpc("member_message_policy_set", { p_policy: policy });
  if (error) throw new AppError("invalid", "member_policy", { serverMessage: "Your message setting could not be saved." });
}

// ---- Private messages ----------------------------------------------------------

export const MESSAGE_BLOCK_COPY: Record<string, string> = {
  sign_in: "Sign in to send a message.",
  self: "This is you.",
  profile_required: "Finish your member profile to send messages.",
  restricted: "Your account is restricted from messaging right now.",
  unavailable: "This member is no longer available.",
  blocked: "You can't message each other because one of you has blocked the other.",
  messages_off: "This member has turned direct messages off.",
  your_messages_off: "You have turned direct messages off. Change it on your profile to send messages.",
  following_only: "This member only accepts new messages from people they follow.",
  rate_limited: "You're sending messages too quickly. Wait a moment and try again.",
  not_authenticated: "Your session ended. Sign in again.",
  conversation_not_found: "This conversation is not available.",
  invalid_body: "Write a message of up to 4,000 characters.",
  own_message_not_found: "Messages can only be changed for 24 hours.",
};

export function messageErrorCopy(code: string | null | undefined): string {
  return MESSAGE_BLOCK_COPY[(code ?? "").trim()] ?? "That could not be done. Check your connection and try again.";
}

function dmError(source: string, error: { message?: string | null } | null): AppError {
  const code = rpcMessage(error);
  const offline = /network request failed|failed to fetch|timed? ?out/i.test(code);
  return new AppError(offline ? "offline" : "invalid", source, { code, serverMessage: offline ? undefined : messageErrorCopy(code) });
}

/** Opens (or reuses) the one conversation with a member; returns its id. */
export async function openConversation(userId: string): Promise<string> {
  const { data, error } = await supabase().rpc("dm_open", { p_user_id: userId });
  if (error || typeof data !== "string") throw dmError("dm_open", error);
  return data;
}

export type InboxRow = {
  conversation_id: string;
  other_id: string;
  other_handle: string | null;
  other_name: string;
  other_avatar_key: string | null;
  other_verified: boolean;
  last_message_at: string;
  last_body: string | null;
  last_from_me: boolean;
  unread: number;
  muted: boolean;
  blocked: boolean;
};

export const INBOX_KEY = ["messages", "inbox"] as const;
export const UNREAD_KEY = ["messages", "unread"] as const;

export async function fetchInbox(limit = 100): Promise<InboxRow[]> {
  return rows<InboxRow>("dm_inbox", supabase().rpc("dm_inbox", { p_limit: limit }));
}

export async function fetchUnreadTotal(): Promise<number> {
  const data = await run<number>("dm_unread", supabase().rpc("dm_unread_total"));
  return typeof data === "number" ? data : 0;
}

export type ConversationInfo = {
  id: string;
  peer: { user_id: string; handle: string | null; display_name: string; avatar_key: string | null; verified: boolean };
  peer_last_read_at: string | null;
  muted: boolean;
  blocked_by_me: boolean;
  send_block: string | null;
};

export function parseConversationInfo(raw: unknown): ConversationInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const v = raw as Record<string, unknown>;
  const peer = (v.peer && typeof v.peer === "object" ? v.peer : null) as Record<string, unknown> | null;
  if (typeof v.id !== "string" || !peer || typeof peer.user_id !== "string") return null;
  return {
    id: v.id,
    peer: {
      user_id: peer.user_id,
      handle: typeof peer.handle === "string" ? peer.handle : null,
      display_name: typeof peer.display_name === "string" ? peer.display_name : "Member",
      avatar_key: typeof peer.avatar_key === "string" ? peer.avatar_key : null,
      verified: peer.verified === true,
    },
    peer_last_read_at: typeof v.peer_last_read_at === "string" ? v.peer_last_read_at : null,
    muted: v.muted === true,
    blocked_by_me: v.blocked_by_me === true,
    send_block: typeof v.send_block === "string" ? v.send_block : null,
  };
}

export async function fetchConversationInfo(id: string): Promise<ConversationInfo | null> {
  return parseConversationInfo(await run<unknown>("dm_info", supabase().rpc("dm_conversation_info", { p_conversation_id: id })));
}

export type DirectMessage = { id: string; conversation_id: string; sender_id: string; body: string; created_at: string; edited_at: string | null; deleted_at: string | null };
const MESSAGE_COLUMNS = "id,conversation_id,sender_id,body,created_at,edited_at,deleted_at";
export const MESSAGE_PAGE = 50;

/** Newest page (or the page before `before`), returned oldest first. */
export async function fetchMessages(id: string, before?: string): Promise<DirectMessage[]> {
  let query = supabase().from("dm_messages").select(MESSAGE_COLUMNS).eq("conversation_id", id);
  if (before) query = query.lt("created_at", before);
  const list = await rows<DirectMessage>("dm_messages", query.order("created_at", { ascending: false }).limit(MESSAGE_PAGE));
  return list.reverse();
}

export const SINCE_PAGE = 100;

export async function fetchMessagesSince(id: string, since: string | null): Promise<DirectMessage[]> {
  let query = supabase().from("dm_messages").select(MESSAGE_COLUMNS).eq("conversation_id", id);
  if (since) query = query.gte("created_at", since);
  return rows<DirectMessage>("dm_messages", query.order("created_at", { ascending: true }).order("id", { ascending: true }).limit(SINCE_PAGE));
}

export async function fetchMessage(messageId: string): Promise<DirectMessage | null> {
  return run<DirectMessage>("dm_messages", supabase().from("dm_messages").select(MESSAGE_COLUMNS).eq("id", messageId).maybeSingle());
}

/** Merge by id (newer copy wins) and keep time order. */
export function mergeMessages(current: DirectMessage[], incoming: DirectMessage[]): DirectMessage[] {
  const byId = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
}

export async function sendMessage(id: string, body: string): Promise<string> {
  const { data, error } = await supabase().rpc("dm_send", { p_conversation_id: id, p_body: body });
  if (error || typeof data !== "string") throw dmError("dm_send", error);
  return data;
}

export async function editMessage(messageId: string, body: string): Promise<void> {
  const { error } = await supabase().rpc("dm_message_edit", { p_message_id: messageId, p_body: body });
  if (error) throw dmError("dm_edit", error);
}

export async function deleteMessage(messageId: string): Promise<void> {
  const { error } = await supabase().rpc("dm_message_delete", { p_message_id: messageId });
  if (error) throw dmError("dm_delete", error);
}

/** Marks read up to `throughId`, the newest message on screen; a message arriving meanwhile stays unread. */
export async function markConversationRead(id: string, throughId: string): Promise<void> {
  await supabase().rpc("dm_mark_read", { p_conversation_id: id, p_through: throughId }).then(() => undefined, () => undefined);
}

export async function setConversation(id: string, patch: { muted?: boolean; hidden?: boolean }): Promise<void> {
  const { error } = await supabase().rpc("dm_conversation_set", { p_conversation_id: id, p_muted: patch.muted ?? null, p_hidden: patch.hidden ?? null });
  if (error) throw dmError("dm_settings", error);
}

export const EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;
export const MESSAGE_MAX = 4000;
