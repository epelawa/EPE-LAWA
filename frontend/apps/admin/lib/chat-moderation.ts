/**
 * Shapes and plain-language copy for website chat moderation. Everything runs
 * through the staff_chat_* database functions (shared with the app's admin
 * mode), which check the moderation role, record each action and audit it.
 */

export type ChatContent = {
  t?: string; body?: string; media?: { name?: string }; poll?: { question?: string };
  location?: { label?: string }; share?: { title?: string };
};

export type ChatLimits = {
  max_group_members: number; max_file_mb: number; general_retention_days: number;
  new_account_hours: number; new_account_daily_messages: number; edit_minutes: number;
};

export type ChatOverview = {
  general: { id: string; title: string; about: string | null; post_policy: "all" | "admins"; slow_mode_seconds: number; locked: boolean; rules: string | null; members: number } | null;
  limits: ChatLimits | null;
  filters: { id: string; phrase: string; action: "block" | "flag" }[];
  channels: { id: string; title: string; about: string | null; disabled: boolean; members: number }[];
  stats: { open_reports: number; groups: number; messages_today: number; restricted: number };
};

export type ChatReport = {
  id: string; target_kind: "message" | "user" | "group"; reason: string; details: string | null;
  evidence: { content?: ChatContent }[] | null; status: "open" | "actioned" | "dismissed";
  action: string | null; resolution_note: string | null; created_at: string;
  reporter: { handle: string | null; display_name: string } | null;
  target: { user_id: string; handle: string | null; display_name: string; restriction: string | null } | null;
  conversation: { id: string; kind: string; title: string | null; e2ee: boolean; disabled: boolean } | null;
  message: { id: string; body: string | null; deleted: boolean } | null;
};

export type StaffGroup = {
  id: string; kind: "group" | "channel"; title: string; visibility: "public" | "private"; disabled: boolean;
  disabled_reason: string | null; last_message_at: string | null; members: number; owner: string | null; reports: number;
};

export type Restriction = { user_id: string; level: "mute" | "suspend" | "ban"; until: string | null; reason: string | null; handle: string | null; display_name: string };

export const CHAT_REPORT_REASONS: Record<string, string> = {
  spam: "Spam or scam", harassment: "Harassment or bullying", hate: "Hate speech", violence: "Violence or threats",
  sexual: "Sexual content", child_safety: "Child safety", misinformation: "False information", impersonation: "Pretending to be someone", other: "Something else",
};

export const DURATIONS = [
  { hours: 24, label: "1 day" },
  { hours: 24 * 7, label: "7 days" },
  { hours: 24 * 30, label: "30 days" },
  { hours: 0, label: "Until lifted" },
] as const;

export const RESTRICTION_LABEL: Record<string, string> = { mute: "Can't send", suspend: "Suspended", ban: "Banned" };

export const REPORT_ACTIONS = [
  { value: "dismiss", label: "Dismiss (no action)" },
  { value: "delete_message", label: "Delete the message for everyone" },
  { value: "warn", label: "Warn the member" },
  { value: "mute", label: "Stop them sending (mute)" },
  { value: "suspend", label: "Suspend their chats" },
  { value: "ban", label: "Ban from chats" },
  { value: "disable_group", label: "Disable the group" },
] as const;

export const ACTIONS = new Set(["warn", "mute", "suspend", "ban", "unban", "delete_message", "disable_group", "enable_group", "remove_group"]);

/** Database refusal codes in plain words. */
export const CHAT_ADMIN_ERRORS: Record<string, string> = {
  not_allowed: "That can't be done to this chat.",
  not_found: "That chat or report no longer exists.",
  invalid: "Check the details: a reason of at least 3 characters is needed.",
  forbidden: "Your account can't moderate chats.",
};

function preview(content: ChatContent): string {
  switch (content.t) {
    case "text": return content.body ?? "";
    case "image": return content.body ? `Photo: ${content.body}` : "Photo";
    case "video": return content.body ? `Video: ${content.body}` : "Video";
    case "voice": return "Voice message";
    case "document": return `Document: ${content.media?.name ?? "file"}`;
    case "location": return content.location?.label ? `Location: ${content.location.label}` : "Location";
    case "poll": return `Poll: ${content.poll?.question ?? ""}`;
    case "share": return content.share?.title ?? "Shared from Epe Lawa";
    default: return "Message";
  }
}

/** What the reported message said: the server copy for plain chats, or the reporter's decrypted copy for encrypted ones. */
export function reportedText(report: ChatReport): string | null {
  if (report.message?.deleted) return "The message was deleted.";
  if (report.message?.body) return report.message.body;
  const evidence = report.evidence?.find((item) => item.content)?.content;
  if (evidence) return `${preview(evidence)} (shared by the reporter from an encrypted chat)`;
  if (report.message && report.conversation?.e2ee) return "Encrypted message. The reporter didn't share its content.";
  return null;
}

export function chatName(conversation: ChatReport["conversation"]): string {
  if (!conversation) return "";
  if (conversation.kind === "general") return "General Group";
  if (conversation.kind === "dm") return "a private chat";
  return conversation.title ?? "a group";
}

export function personName(person: { handle: string | null; display_name: string } | null): string {
  if (!person) return "Unknown member";
  return person.handle ? `${person.display_name} (@${person.handle})` : person.display_name;
}
