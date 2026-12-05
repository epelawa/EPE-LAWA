/** Support desk vocabulary for admin mode (same keys as the website's lib/support/rules). */
import type { Tone } from "./ui";

export const SUPPORT_FILTERS = [
  { value: "attention", label: "Needs a reply" },
  { value: "active", label: "All active" },
  { value: "resolved", label: "Resolved" },
  { value: "closed", label: "Closed" },
] as const;
export type SupportFilter = (typeof SUPPORT_FILTERS)[number]["value"];

export const SUPPORT_STATUS = [
  { key: "open", label: "Open", tone: "warning" },
  { key: "in_progress", label: "In progress", tone: "info" },
  { key: "awaiting_customer", label: "Waiting for requester", tone: "neutral" },
  { key: "resolved", label: "Resolved", tone: "success" },
  { key: "closed", label: "Closed", tone: "neutral" },
] as const satisfies ReadonlyArray<{ key: string; label: string; tone: Tone }>;
export type SupportStatusKey = (typeof SUPPORT_STATUS)[number]["key"];

export const SUPPORT_PRIORITY = ["low", "normal", "high", "urgent"] as const;

export const SUPPORT_CATEGORY: Record<string, string> = {
  general: "General question", account: "Account or sign-in", technical: "Something is broken", business: "Business listing",
  advertising: "Advertising", news: "A news story", privacy: "Privacy or data", other: "Something else",
};

export const AUTHOR: Record<string, string> = { customer: "Requester", staff: "Staff", ai: "AI assistant", system: "System" };

export function statusInfo(key: string): { label: string; tone: Tone } {
  const found = SUPPORT_STATUS.find((entry) => entry.key === key);
  return found ? { label: found.label, tone: found.tone } : { label: key, tone: "neutral" };
}

export function priorityTone(priority: string): Tone {
  return priority === "urgent" ? "danger" : priority === "high" ? "warning" : "neutral";
}

export type TicketRow = { id: string; reference: string; requester_name: string; requester_email: string; category: string; priority: string; status: string; subject: string; needs_human: boolean; ai_summary: string | null; last_message_at: string; created_at: string; message_count: number; last_author: string | null };
export type TicketMessage = { id: string; author_kind: string; author_email: string | null; body: string; internal: boolean; created_at: string };
export type Ticket = TicketRow & { assigned_to: string | null };
