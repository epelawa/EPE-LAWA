/**
 * Member profiles, follows and the "who can message me" setting. Everything goes
 * through the same database functions the website uses (member_profile_card,
 * member_follow_toggle, member_message_policy_set), so blocks and rate limits are
 * enforced server-side. Chats themselves live in features/chat.
 */
import { AppError } from "../../lib/errors";
import { rows, run, supabase } from "../../lib/supabase";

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

export const MESSAGE_BLOCK_COPY: Record<string, string> = {
  sign_in: "Sign in to send a message.",
  self: "This is you.",
  profile_required: "Finish your member profile to send messages.",
  restricted: "Your account is restricted from messaging right now.",
  unavailable: "This member is no longer available.",
  blocked: "You can't message each other because one of you has blocked the other.",
  messages_off: "This member has turned messages off.",
  your_messages_off: "You have turned messages off. Change it in Me → Privacy to send messages.",
  following_only: "This member only accepts new messages from people they follow.",
  rate_limited: "You're sending messages too quickly. Wait a moment and try again.",
  not_authenticated: "Your session ended. Sign in again.",
};
