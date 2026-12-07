/**
 * Chat moderation for admin mode. Everything goes through the staff_chat_*
 * database functions (the same ones the website admin uses), which check the
 * moderation role, record every action and write the audit log.
 */
import type { ChatContent, ChatKind } from "../chat/api";
import { previewOf } from "../chat/api";

export type ChatOverview = {
  general: { id: string; title: string; about: string | null; photo_key: string | null; post_policy: "all" | "admins"; slow_mode_seconds: number; locked: boolean; rules: string | null; members: number } | null;
  limits: ChatLimits | null;
  filters: { id: string; phrase: string; action: "block" | "flag" }[];
  channels: { id: string; title: string; about: string | null; disabled: boolean; members: number }[];
  stats: { open_reports: number; groups: number; messages_today: number; restricted: number };
};

export type ChatLimits = {
  max_group_members: number; max_file_mb: number; general_retention_days: number;
  new_account_hours: number; new_account_daily_messages: number; edit_minutes: number;
};

export type ChatReport = {
  id: string; target_kind: "message" | "user" | "group"; reason: string; details: string | null; evidence: { id?: string; content?: ChatContent; at?: string }[] | null;
  status: "open" | "actioned" | "dismissed"; action: string | null; resolution_note: string | null; created_at: string; resolved_at: string | null;
  reporter: { user_id: string; handle: string | null; display_name: string } | null;
  target: { user_id: string; handle: string | null; display_name: string; restriction: string | null } | null;
  conversation: { id: string; kind: ChatKind; title: string | null; e2ee: boolean; disabled: boolean } | null;
  message: { id: string; kind: string; body: string | null; deleted: boolean; created_at: string } | null;
};

export type StaffGroup = {
  id: string; kind: "group" | "channel"; title: string; visibility: "public" | "private"; disabled: boolean; disabled_reason: string | null;
  created_at: string; last_message_at: string | null; members: number; owner: string | null; reports: number;
};

export type Restriction = { user_id: string; level: "mute" | "suspend" | "ban"; until: string | null; reason: string | null; updated_at: string; handle: string | null; display_name: string };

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

/** What the reported message said: the server copy for plain chats, or the reporter's decrypted copy for encrypted ones. */
export function reportedText(report: ChatReport): string | null {
  if (report.message?.deleted) return "The message was deleted.";
  if (report.message?.body) return report.message.body;
  const evidence = report.evidence?.find((e) => e.content)?.content;
  if (evidence) return `${previewOf(evidence)} (shared by the reporter from an encrypted chat)`;
  if (report.message && report.conversation?.e2ee) return "Encrypted message. The reporter didn't share its content.";
  return null;
}
