/**
 * Shared shapes and copy for the member social layer (profiles, follows and
 * the "who can message me" setting; chats themselves are in the app). Pure
 * functions only so server and client components (and tests) can use them.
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
  messages_off: "This member has turned messages off.",
  your_messages_off: "You have turned messages off. Change it on your profile to send messages.",
  following_only: "This member only accepts new messages from people they follow.",
  rate_limited: "You're sending messages too quickly. Wait a moment and try again.",
  not_authenticated: "Your session ended. Sign in again.",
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
