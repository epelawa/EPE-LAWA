/**
 * Shared shapes and copy for the member social layer (profiles, follows,
 * direct messages) and the Village Square upgrades. Pure functions only so
 * server and client components (and tests) can use them.
 */

export const HANDLE_PATTERN = /^[a-z0-9_]{3,24}$/;

export function cleanHandle(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = decodeURIComponent(raw).trim().replace(/^@/, "").toLowerCase();
  return HANDLE_PATTERN.test(value) ? value : null;
}

export function memberHref(handle: string | null | undefined): string | null {
  return handle && HANDLE_PATTERN.test(handle) ? `/members/${handle}` : null;
}

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type MemberProfileCard = {
  user_id: string;
  handle: string;
  display_name: string;
  avatar_key: string | null;
  bio: string | null;
  verified: boolean;
  joined_at: string;
  followers: number;
  following: number;
  threads: number;
  posts: number;
  answers: number;
  is_self: boolean;
  viewer_follows: boolean;
  follows_viewer: boolean;
  viewer_blocked: boolean;
  /** Why the viewer cannot start a conversation (null = they can). */
  message_block: string | null;
  /** Only present on the member's own card. */
  message_policy: MessagePolicy | null;
};

export type MessagePolicy = "everyone" | "following" | "nobody";

export const MESSAGE_POLICIES: { value: MessagePolicy; label: string; hint: string }[] = [
  { value: "everyone", label: "Everyone", hint: "Any member can start a conversation with you." },
  { value: "following", label: "People I follow", hint: "Only members you follow can start a new conversation." },
  { value: "nobody", label: "Nobody", hint: "Direct messages are off. Nobody can message you." },
];

export function parseProfileCard(raw: unknown): MemberProfileCard | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  if (typeof value.user_id !== "string" || typeof value.handle !== "string") return null;
  const num = (key: string) => (typeof value[key] === "number" ? (value[key] as number) : Number(value[key] ?? 0) || 0);
  const policy = value.message_policy;
  return {
    user_id: value.user_id,
    handle: value.handle,
    display_name: typeof value.display_name === "string" && value.display_name.trim() ? value.display_name : `@${value.handle}`,
    avatar_key: typeof value.avatar_key === "string" ? value.avatar_key : null,
    bio: typeof value.bio === "string" && value.bio.trim() ? value.bio : null,
    verified: value.verified === true,
    joined_at: typeof value.joined_at === "string" ? value.joined_at : "",
    followers: num("followers"),
    following: num("following"),
    threads: num("threads"),
    posts: num("posts"),
    answers: num("answers"),
    is_self: value.is_self === true,
    viewer_follows: value.viewer_follows === true,
    follows_viewer: value.follows_viewer === true,
    viewer_blocked: value.viewer_blocked === true,
    message_block: typeof value.message_block === "string" ? value.message_block : null,
    message_policy: policy === "everyone" || policy === "following" || policy === "nobody" ? policy : null,
  };
}

/** Plain-language reason a message cannot be sent (dm_block_reason codes). */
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
};

export function messageErrorCopy(raw: string | null | undefined): string {
  const code = (raw ?? "").trim();
  return MESSAGE_BLOCK_COPY[code] ?? "That could not be done. Check your connection and try again.";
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

export type DirectMessage = {
  id: string;
  conversation_id: string;
  sender_id: string | null;
  body: string;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
};

export type ConversationInfo = {
  id: string;
  peer: { user_id: string | null; handle: string | null; display_name: string; avatar_key: string | null; verified: boolean };
  peer_last_read_at: string | null;
  muted: boolean;
  blocked_by_me: boolean;
  send_block: string | null;
};

export function parseConversationInfo(raw: unknown): ConversationInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const peer = (value.peer ?? {}) as Record<string, unknown>;
  if (typeof value.id !== "string") return null;
  return {
    id: value.id,
    peer: {
      user_id: typeof peer.user_id === "string" ? peer.user_id : null,
      handle: typeof peer.handle === "string" ? peer.handle : null,
      display_name: typeof peer.display_name === "string" ? peer.display_name : "Member",
      avatar_key: typeof peer.avatar_key === "string" ? peer.avatar_key : null,
      verified: peer.verified === true,
    },
    peer_last_read_at: typeof value.peer_last_read_at === "string" ? value.peer_last_read_at : null,
    muted: value.muted === true,
    blocked_by_me: value.blocked_by_me === true,
    send_block: typeof value.send_block === "string" ? value.send_block : null,
  };
}

/** Merge messages by id, oldest first (realtime + polling + optimistic rows). */
export function mergeMessages(current: DirectMessage[], incoming: DirectMessage[]): DirectMessage[] {
  const byId = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
}

// ---------------------------------------------------------------------------
// Forum helpers
// ---------------------------------------------------------------------------

export const REACTION_KINDS = [
  { kind: "support", emoji: "👍", label: "Support" },
  { kind: "love", emoji: "❤️", label: "Love" },
  { kind: "laugh", emoji: "😂", label: "Haha" },
  { kind: "insightful", emoji: "💡", label: "Insightful" },
  { kind: "sad", emoji: "😢", label: "Sad" },
  { kind: "thanks", emoji: "🙏", label: "Thanks" },
] as const;

export type ReactionKind = (typeof REACTION_KINDS)[number]["kind"];

export function isReactionKind(value: unknown): value is ReactionKind {
  return typeof value === "string" && REACTION_KINDS.some((entry) => entry.kind === value);
}

export type ReactionSummary = { counts: Partial<Record<ReactionKind, number>>; mine: ReactionKind | null };

export function parseReactionSummary(raw: unknown): ReactionSummary & { post_id: string | null } {
  const value = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const counts: Partial<Record<ReactionKind, number>> = {};
  const source = (value.counts && typeof value.counts === "object" ? value.counts : {}) as Record<string, unknown>;
  for (const entry of REACTION_KINDS) {
    const n = Number(source[entry.kind] ?? 0);
    if (Number.isFinite(n) && n > 0) counts[entry.kind] = Math.floor(n);
  }
  return { post_id: typeof value.post_id === "string" ? value.post_id : null, counts, mine: isReactionKind(value.mine) ? value.mine : null };
}

export function reactionTotal(summary: ReactionSummary): number {
  return Object.values(summary.counts).reduce((sum, n) => sum + (n ?? 0), 0);
}

/** Same quote format the app uses (mobile chat.ts buildQuote). */
export function buildQuote(author: string, body: string): string {
  const flat = body.split("\n").filter((line) => !line.startsWith(">")).join(" ").replace(/\s+/g, " ").trim();
  const short = flat.length > 140 ? `${flat.slice(0, 139).trimEnd()}…` : flat;
  return `> ${author}: ${short}\n\n`;
}

export function splitQuote(body: string): { quote: string | null; text: string } {
  const lines = body.split("\n");
  const quoted: string[] = [];
  let i = 0;
  while (i < lines.length && lines[i]!.startsWith(">")) {
    quoted.push(lines[i]!.replace(/^>\s?/, ""));
    i += 1;
  }
  if (!quoted.length) return { quote: null, text: body };
  return { quote: quoted.join("\n").trim() || null, text: lines.slice(i).join("\n").replace(/^\n+/, "") };
}

export type BodySegment = { type: "text" | "link" | "mention"; value: string };
const TOKEN = /(https?:\/\/[^\s<>()]+[^\s<>().,!?;:'"])|(@[a-z0-9_]{3,24})\b/gi;

/** Links (http/https only) and @handles become links; everything else stays text. */
export function segmentBody(text: string): BodySegment[] {
  const out: BodySegment[] = [];
  let last = 0;
  for (const match of text.matchAll(TOKEN)) {
    const index = match.index ?? 0;
    const previous = index > 0 ? text[index - 1] : "";
    if (match[2] && previous && /[A-Za-z0-9_@]/.test(previous)) continue;
    if (index > last) out.push({ type: "text", value: text.slice(last, index) });
    out.push({ type: match[1] ? "link" : "mention", value: match[0] });
    last = index + match[0].length;
  }
  if (last < text.length) out.push({ type: "text", value: text.slice(last) });
  return out;
}

export const EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;

export function canEditPost(createdAt: string, now = Date.now()): boolean {
  const created = Date.parse(createdAt);
  return Number.isFinite(created) && now - created < EDIT_WINDOW_MS;
}

export const FORUM_SORTS = ["active", "trending", "newest", "posts"] as const;
export type ForumSort = (typeof FORUM_SORTS)[number];

export function parseForumSort(raw: unknown): ForumSort {
  return typeof raw === "string" && (FORUM_SORTS as readonly string[]).includes(raw) ? (raw as ForumSort) : "active";
}

export const FORUM_SORT_LABEL: Record<ForumSort, string> = {
  active: "Most recent activity",
  trending: "Trending",
  newest: "Newest",
  posts: "Most posts",
};

/** Order rows to match an id list from an RPC (trending / following). */
export function orderByIds<T extends { id: string }>(rows: T[], ids: string[]): T[] {
  const rank = new Map(ids.map((id, index) => [id, index]));
  return rows.filter((row) => rank.has(row.id)).sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
}

export function viewsLabel(views: number): string {
  return views === 1 ? "Seen by 1 member" : `Seen by ${views.toLocaleString("en-NG")} members`;
}
