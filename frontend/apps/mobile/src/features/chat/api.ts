/**
 * Square chats: typed calls to the chat_* / member_privacy_* functions.
 * Every write is checked again on the server (membership, blocks, limits).
 */
import { supabase } from "../../lib/supabase";
import { AppError, fromSupabase } from "../../lib/errors";

export type ChatKind = "dm" | "group" | "general" | "channel" | "saved";
export type Role = "owner" | "admin" | "member";

export type MediaRef = {
  key: string; size: number; mime?: string; name?: string; w?: number; h?: number; duration?: number; waveform?: number[];
  /** E2EE only (inside the envelope): AES-256-GCM key of the encrypted blob. */
  k?: string;
};
export type ChatContent = {
  t: "text" | "image" | "video" | "voice" | "document" | "location" | "poll" | "share" | "sticker" | "edit";
  body?: string;
  media?: MediaRef;
  reply?: { id: string; preview: string; sender?: string };
  poll?: { question: string; options: string[]; multi?: boolean };
  share?: { kind: string; title: string; url: string; image?: string | null };
  location?: { lat: number; lng: number; label?: string };
  link?: { url: string; title?: string; description?: string; image?: string };
  /** For t = "sticker": a still or animated image (WebP, PNG, GIF) or a short looping video. */
  sticker?: { video?: boolean; animated?: boolean; emoji?: string };
  /** For t = "edit": the message being replaced. */
  target?: string;
};

export type InboxRow = {
  id: string; kind: ChatKind; e2ee: boolean; role: Role; title: string; photo_key: string | null;
  peer: { user_id: string; handle: string | null; verified: boolean } | null;
  muted: boolean; muted_until: string | null; archived: boolean; pinned_at: string | null; locked: boolean;
  disabled: boolean; conversation_locked: boolean; post_policy: "all" | "admins"; last_message_at: string;
  last: { id: string; sender_id: string | null; kind: string; deleted: boolean; body: string | null; created_at: string; sender_name: string | null } | null;
  /** Your own newest message in this chat, with its delivery/read state (20270205091000). */
  last_mine?: { id: string; kind: string; body: string | null; created_at: string } | null;
  mine_read?: boolean; mine_delivered?: boolean;
  unread: number; mentioned: boolean; members: number | null;
};

export type ServerMessage = {
  id: string; conversation_id: string; sender_id: string | null; sender_device: number | null;
  sender: { handle: string | null; display_name: string; avatar_key: string | null; verified: boolean } | null;
  as_org: boolean; kind: string; body: string | null; media: MediaRef | null; payload: Record<string, unknown> | null;
  reply_to: string | null; forwarded: boolean; mentions: string[]; edited_at: string | null; deleted: boolean;
  created_at: string; expires_at: string | null; envelope: { type: number; body: string } | null;
  /** Only on your own messages: the id this phone gave it before sending (see clientUuid). */
  client_id?: string | null;
  reactions: { emoji: string; count: number; mine: boolean }[]; starred: boolean;
  poll: { counts: number[]; voters: number; mine: number[] } | null;
  conversation_title?: string;
};

export type Member = {
  user_id: string; role: Role; handle: string | null; display_name: string; avatar_key: string | null; verified: boolean;
  last_read_at: string | null; last_delivered_at: string | null;
};

export type ChatInfo = {
  id: string; kind: ChatKind; e2ee: boolean; member: boolean; title: string | null; about: string | null; photo_key: string | null;
  visibility: "public" | "private"; join_approval: boolean; post_policy: "all" | "admins"; slow_mode_seconds: number; locked: boolean;
  rules: string | null; disappearing_seconds: number | null; disabled: boolean; disabled_reason: string | null; invite_code: string | null;
  members_count: number; requested?: boolean;
  me?: { role: Role; admin: boolean; staff: boolean; muted_until: string | null; archived: boolean; pinned: boolean; locked: boolean;
    notify_preview: boolean; tone: Tone; joined_at: string; post_muted_until: string | null };
  peer?: { user_id: string; handle: string | null; display_name: string; avatar_key: string | null; about: string | null; verified: boolean;
    last_seen_at: string | null; send_block: string | null; blocked_by_me: boolean } | null;
  members?: Member[];
  pins?: { message_id: string; kind: string; body: string | null; created_at: string }[];
  requests?: number | null;
  bans?: { user_id: string; display_name: string; reason: string | null }[] | null;
};

export type Tone = "default" | "soft" | "bright" | "silent";
export type PersonHit = { user_id: string; handle: string | null; display_name: string; avatar_key: string | null; verified?: boolean; follows_you?: boolean; hash?: string };
export type DiscoverRow = { id: string; kind: ChatKind; title: string; about: string | null; photo_key: string | null; join_approval: boolean; members: number; joined: boolean; requested: boolean };
export type Privacy = {
  last_seen: Visibility; photo: Visibility; about: Visibility; online: Visibility; read_receipts: boolean; typing: boolean;
  who_can_add: Visibility; disappearing_default: number | null; message_policy: "everyone" | "following" | "nobody"; phone_discoverable: boolean;
  birth_month?: number | null; birth_day?: number | null; birthday_emails?: boolean; checkin_emails?: boolean; checkin_unsubscribed_at?: string | null;
};
export type Visibility = "everyone" | "contacts" | "nobody";

export const INBOX_KEY = ["chat", "inbox"] as const;
export const UNREAD_KEY = ["chat", "unread"] as const;
export const MESSAGE_MAX = 4000;
export const PAGE = 50;

export const CHAT_ERROR_COPY: Record<string, string> = {
  sign_in: "Sign in to use chats.",
  profile_required: "Finish your member profile to use chats.",
  restricted: "Your account can't post right now.",
  chat_suspended: "Your chat access is suspended. See your notifications for details.",
  chat_muted: "You can read chats but can't send messages for now.",
  not_member: "You're not in this chat.",
  not_allowed: "That isn't allowed here.",
  not_found: "This chat isn't available.",
  disabled: "This group was disabled by Epe Lawa.",
  locked: "Admins have locked this chat for now.",
  admins_only: "Only admins can do that here.",
  slow_mode: "Slow mode is on. Wait a little before sending again.",
  rate_limited: "You're sending too fast. Wait a moment, then try again.",
  new_account_limit: "New accounts have a daily message limit. It lifts after your first day.",
  links_new_account: "New accounts can't post links in the General Group yet.",
  blocked_words: "Your message contains words that aren't allowed here.",
  blocked: "You can't message each other.",
  following_only: "They only accept new messages from people they follow.",
  messages_off: "They've turned off messages.",
  your_messages_off: "Turn on messages in Me → Privacy to send.",
  unavailable: "This account is no longer available.",
  edit_window: "Messages can only be edited for a short time after sending.",
  pin_limit: "Up to 5 messages can be pinned. Unpin one first.",
  chat_pin_limit: "You can pin up to 5 chats.",
  member_limit: "This group is full.",
  cannot_leave_general: "Everyone is in the General Group. You can mute it instead.",
  banned: "You were removed from this group.",
  device_limit: "You have 5 devices. Remove one in Me → Privacy → Devices.",
  device_pending: "One more step for this phone: confirm it in Me → Privacy → Chat devices (an email code works, no other phone needed).",
  invalid: "That couldn't be sent. Check it and try again.",
  friend_code_invalid: "That QR code isn't valid any more. Ask them to show it again.",
  self: "That's your own QR code.",
};

export function chatErrorText(code: string | null | undefined): string {
  return CHAT_ERROR_COPY[(code ?? "").trim()] ?? "That didn't go through. Check your connection and try again.";
}

async function call<T>(name: string, args: Record<string, unknown> = {}, signal?: AbortSignal): Promise<T> {
  let result: { data: unknown; error: { code?: string; message?: string } | null; status?: number };
  try {
    // Leaving a chat aborts its requests (the signal), so nothing lands on a closed screen.
    const request = supabase().rpc(name, args);
    result = await (signal ? request.abortSignal(signal) : request);
  } catch (error) {
    throw fromSupabase({ message: error instanceof Error ? error.message : String(error) }, name);
  }
  if (result.error) {
    const code = (result.error.message ?? "").trim();
    if (result.error.code === "P0001" && CHAT_ERROR_COPY[code]) {
      throw new AppError(code === "rate_limited" || code === "slow_mode" ? "rate_limited" : "invalid", name, { code, serverMessage: chatErrorText(code) });
    }
    throw fromSupabase(result.error, name, result.status);
  }
  return result.data as T;
}

export const fetchInbox = () => call<InboxRow[]>("chat_inbox").then((rows) => rows ?? []);
export const fetchUnread = () => call<number>("chat_unread_total").then((n) => Number(n) || 0);
export const fetchInfo = (id: string, signal?: AbortSignal) => call<ChatInfo | null>("chat_info", { p_conversation: id }, signal);
export const fetchPage = (id: string, device: number | null, before?: string, signal?: AbortSignal) =>
  call<ServerMessage[]>("chat_messages_page", { p_conversation: id, p_device: device, p_before: before ?? null, p_limit: PAGE }, signal).then((rows) => rows ?? []);
/** Just the newest message (a foreground alert being made readable). */
export const fetchLatest = (id: string, device: number | null) =>
  call<ServerMessage[]>("chat_messages_page", { p_conversation: id, p_device: device, p_before: null, p_limit: 1 }).then((rows) => rows?.[0] ?? null);
export const fetchMessage = (id: string, device: number | null, signal?: AbortSignal) => call<ServerMessage | null>("chat_message_get", { p_message: id, p_device: device }, signal);
export const openDm = (userId: string) => call<string>("chat_open_dm", { p_user: userId });
/** "Message" on a business page: the chat with the listing's owner (the owner's id never reaches the app). */
export const openBusinessChat = (slug: string) => call<string>("business_open_chat", { p_slug: slug });
export const savedId = () => call<string>("chat_saved_id");

/** Personal QR codes: scanning someone's code makes you friends (you follow each other). */
export type Friend = { user_id: string; handle: string | null; display_name: string; avatar_key: string | null; verified: boolean; since?: string };
export const friendCodeMine = (reset = false) => call<string>("friend_code_mine", { p_reset: reset });
export const friendAddByCode = (code: string) => call<Friend>("friend_add_by_code", { p_code: code });
export const friendsList = () => call<Friend[]>("friends_list").then((rows) => rows ?? []);
export const generalId = () => call<string | null>("chat_general_id");

export type SendArgs = {
  kind: string; body?: string | null; media?: MediaRef | null; payload?: Record<string, unknown> | null;
  replyTo?: string | null; forwarded?: boolean; mentions?: string[]; envelopes?: unknown[] | null; device?: number | null;
  /** The same id on every retry: the server keeps one copy (a send that timed out but arrived isn't posted twice). */
  clientId?: string | null;
};
export const sendRaw = (id: string, a: SendArgs) => call<{ id: string; created_at: string; duplicate?: boolean }>("chat_send", {
  p_conversation: id, p_kind: a.kind, p_body: a.body ?? null, p_media: a.media ?? null, p_payload: a.payload ?? null,
  p_reply_to: a.replyTo ?? null, p_forwarded: a.forwarded ?? false, p_mentions: a.mentions ?? [], p_envelopes: a.envelopes ?? null, p_device: a.device ?? null,
  p_client_id: a.clientId ?? null,
});

export { clientUuid } from "./rules";
export const editRaw = (messageId: string, body: string | null, envelopes: unknown[] | null) =>
  call<void>("chat_message_edit", { p_message: messageId, p_body: body, p_envelopes: envelopes });
export const deleteMessage = (messageId: string, forEveryone: boolean) => call<void>("chat_message_delete", { p_message: messageId, p_for_everyone: forEveryone });
export const react = (messageId: string, emoji: string | null) => call<void>("chat_react", { p_message: messageId, p_emoji: emoji });
export const star = (messageId: string, on: boolean) => call<void>("chat_star", { p_message: messageId, p_on: on });
export const pin = (messageId: string, on: boolean) => call<void>("chat_pin", { p_message: messageId, p_on: on });
export const vote = (messageId: string, options: number[]) => call<void>("chat_poll_vote", { p_message: messageId, p_options: options });
export const markRead = (id: string, upto?: string) => call<void>("chat_mark_read", { p_conversation: id, p_upto: upto ?? null });
export const setMine = (id: string, patch: Record<string, unknown>) => call<void>("chat_member_set", { p_conversation: id, p_patch: patch });
export const createGroup = (title: string, about: string, photoKey: string | null, visibility: "public" | "private", approval: boolean, members: string[]) =>
  call<{ id: string; added: string[]; skipped: { user_id: string; reason: string }[] }>("chat_group_create", {
    p_title: title, p_about: about, p_photo_key: photoKey, p_visibility: visibility, p_join_approval: approval, p_members: members,
  });
export const updateGroup = (id: string, patch: Record<string, unknown>) => call<void>("chat_group_update", { p_conversation: id, p_patch: patch });
export const addMembers = (id: string, users: string[]) => call<{ added: string[]; skipped: { user_id: string; reason: string }[] }>("chat_members_add", { p_conversation: id, p_users: users });
export const setRole = (id: string, user: string, role: Role) => call<void>("chat_member_set_role", { p_conversation: id, p_user: user, p_role: role });
export const removeMember = (id: string, user: string, ban: boolean, reason?: string) =>
  call<void>("chat_member_remove", { p_conversation: id, p_user: user, p_ban: ban, p_reason: reason ?? null });
export const unban = (id: string, user: string) => call<void>("chat_unban", { p_conversation: id, p_user: user });
export const leave = (id: string) => call<void>("chat_leave", { p_conversation: id });
/** Clear chat (for me): every message so far is hidden on all my phones. Returns how many. */
export const clearChat = (id: string) => call<number>("chat_clear", { p_conversation: id });
/** Delete chat (one-to-one / Saved): history cleared and the chat leaves the list until a newer message. */
export const deleteChat = (id: string) => call<void>("chat_leave", { p_conversation: id });
/** Several messages at once (select mode, up to 200). Each is checked like a single delete. */
export const deleteMessages = (ids: string[], forEveryone: boolean) => call<number>("chat_messages_delete", { p_messages: ids.slice(0, 200), p_for_everyone: forEveryone });

/** The blocked-word phrases this phone checks before sealing a message (see blocked-words.ts). */
export const fetchBlockedWords = () => call<string[]>("chat_blocked_words");
/** Mark as unread: the latest message from someone else counts as new again. */
export const markUnread = (id: string) => call<void>("chat_mark_unread", { p_conversation: id });
/** Remove a friend (both follows go; the chat and any block stay as they are). */
export const removeFriend = (user: string) => call<void>("friend_remove", { p_user: user });
export const inviteLink = (id: string, reset = false) => call<string>("chat_invite_link", { p_conversation: id, p_reset: reset });
export const invitePreview = (code: string) => call<{ id: string; kind: ChatKind; title: string; about: string | null; photo_key: string | null; members: number; joined: boolean; join_approval: boolean } | null>("chat_invite_preview", { p_code: code });
export const join = (id: string | null, code?: string | null, note?: string) =>
  call<"joined" | "requested" | "not_found" | "disabled" | "banned" | "member_limit">("chat_join", { p_conversation: id, p_code: code ?? null, p_note: note ?? null });
export const joinRequests = (id: string) => call<(PersonHit & { note: string | null; created_at: string })[]>("chat_join_requests_list", { p_conversation: id });
export const decideJoin = (id: string, user: string, approve: boolean) => call<void>("chat_join_decide", { p_conversation: id, p_user: user, p_approve: approve });
export const discover = (query: string) => call<DiscoverRow[]>("chat_discover", { p_query: query || null, p_limit: 40 }).then((r) => r ?? []);
export const searchServer = (query: string, conversation?: string) => call<ServerMessage[]>("chat_search", { p_query: query, p_conversation: conversation ?? null }).then((r) => r ?? []);
export const starred = () => call<ServerMessage[]>("chat_starred").then((r) => r ?? []);
export const searchPeople = (query: string) => call<PersonHit[]>("chat_member_search", { p_query: query, p_limit: 20 }).then((r) => r ?? []);
export const phoneLookup = (hashes: string[]) => call<PersonHit[]>("chat_phone_lookup", { p_hashes: hashes }).then((r) => r ?? []);
export const phoneSet = (hash: string | null) => call<void>("chat_phone_set", { p_hash: hash });
export const report = (kind: "message" | "user" | "group", args: { conversation?: string | null; message?: string | null; user?: string | null; reason: string; details?: string; evidence?: unknown[] | null }) =>
  call<string>("chat_report", { p_target_kind: kind, p_conversation: args.conversation ?? null, p_message: args.message ?? null, p_user: args.user ?? null, p_reason: args.reason, p_details: args.details ?? null, p_evidence: args.evidence ?? null });
/** Messages this phone can't read (sent before it was set up): ask the sender's phone to seal them again. */
export const envelopeRequest = (messageIds: string[], device: number) =>
  call<number>("chat_envelope_request", { p_messages: messageIds.slice(0, 100), p_device: device });
export type EnvelopeAsk = { message_id: string; conversation_id: string; user_id: string; device_id: number };
/** Requests waiting for messages this phone sent. */
export const envelopeRequestsPending = (device: number) => call<EnvelopeAsk[]>("chat_envelope_requests_pending", { p_device: device }).then((r) => r ?? []);
export const envelopeFulfil = (messageId: string, envelopes: unknown[]) => call<number>("chat_envelope_fulfil", { p_message: messageId, p_envelopes: envelopes });
/** Everyone in a group or the General chat (any member can see it), owners and admins first, 50 at a time. */
export type MemberRow = { user_id: string; role: Role; handle: string | null; display_name: string; avatar_key: string | null; verified: boolean };
export const membersList = (id: string, query = "", offset = 0) =>
  call<MemberRow[]>("chat_members_list", { p_conversation: id, p_query: query.trim() || null, p_offset: offset }).then((r) => r ?? []);
export const privacyGet = () => call<Privacy>("member_privacy_get");
export const privacySet = (patch: Partial<Privacy>) => call<void>("member_privacy_set", { p_patch: patch });
export const communicationPreferencesSet = (input: { birthMonth: number | null; birthDay: number | null; birthdayEmails: boolean; checkinEmails: boolean }) => call<void>("member_communication_preferences_set", {
  p_birth_month: input.birthMonth,
  p_birth_day: input.birthDay,
  p_birthday_emails: input.birthdayEmails,
  p_checkin_emails: input.checkinEmails,
});
export const presencePing = () => call<void>("chat_presence_ping").catch(() => undefined);
/** Who of these people (you have a private chat with) is online now, under their privacy settings. */
export const presenceMany = (users: string[]) =>
  users.length ? call<{ user_id: string; online: boolean }[]>("chat_presence_many", { p_users: users.slice(0, 200) }).then((r) => new Set((r ?? []).filter((x) => x.online).map((x) => x.user_id))) : Promise.resolve(new Set<string>());

export const REPORT_REASONS = [
  { value: "spam", label: "Spam or scam" },
  { value: "harassment", label: "Harassment or bullying" },
  { value: "hate", label: "Hate speech" },
  { value: "violence", label: "Violence or threats" },
  { value: "sexual", label: "Sexual content" },
  { value: "child_safety", label: "Child safety" },
  { value: "impersonation", label: "Pretending to be someone" },
  { value: "other", label: "Something else" },
] as const;

export const MUTE_OPTIONS = [
  { label: "8 hours", ms: 8 * 3600_000 },
  { label: "1 week", ms: 7 * 86400_000 },
  { label: "Always", ms: null },
] as const;

export const DISAPPEARING_OPTIONS = [
  { label: "Off", seconds: 0 },
  { label: "24 hours", seconds: 86400 },
  { label: "7 days", seconds: 604800 },
  { label: "30 days", seconds: 2592000 },
] as const;

export const TONES: { value: Tone; label: string }[] = [
  { value: "default", label: "Default" },
  { value: "soft", label: "Soft (no vibration)" },
  { value: "bright", label: "Loud and urgent" },
  { value: "silent", label: "Silent" },
];

export function previewOf(content: ChatContent | null, fallbackKind?: string): string {
  if (!content) return fallbackKind === "e2ee" ? "Encrypted message" : "Message";
  switch (content.t) {
    case "text": return content.body ?? "";
    case "image": return content.body ? `Photo: ${content.body}` : "Photo";
    case "video": return content.body ? `Video: ${content.body}` : "Video";
    case "voice": return "Voice message";
    case "document": return `Document: ${content.media?.name ?? "file"}`;
    case "location": return content.location?.label ? `Location: ${content.location.label}` : "Location";
    case "poll": return `Poll: ${content.poll?.question ?? ""}`;
    case "share": return content.share?.title ?? "Shared from Epe Lawa";
    case "sticker": return content.sticker?.emoji ? `${content.sticker.emoji} Sticker` : "Sticker";
    default: return "Message";
  }
}

/** Server rows for rooms the server can read (General Group, channels) become content directly. */
export function plainContent(message: ServerMessage): ChatContent | null {
  if (message.kind === "e2ee" || message.deleted) return null;
  const payload = message.payload ?? {};
  const reply = payload.reply as ChatContent["reply"] | undefined;
  switch (message.kind) {
    case "text": return { t: "text", body: message.body ?? "", reply, link: payload.link as ChatContent["link"] };
    case "image": case "video": case "voice": case "document":
      return { t: message.kind, body: message.body ?? undefined, media: message.media ?? undefined, reply };
    case "location": return { t: "location", location: payload.location as ChatContent["location"], reply };
    case "poll": return { t: "poll", poll: { question: String(payload.question ?? ""), options: (payload.options as string[]) ?? [], multi: Boolean(payload.multi) } };
    case "share": return { t: "share", body: message.body ?? undefined, share: payload.share as ChatContent["share"], reply };
    case "sticker": return { t: "sticker", media: message.media ?? undefined, sticker: (payload.sticker as ChatContent["sticker"]) ?? {}, reply };
    case "system": return { t: "text", body: message.body ?? "" };
    default: return null;
  }
}
