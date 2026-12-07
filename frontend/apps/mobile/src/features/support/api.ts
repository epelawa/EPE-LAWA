/**
 * Me → Help & Support: tickets opened from the app. The member writes a
 * category, subject, message and up to 5 photos; the team replies from the web
 * or app admin; every reply and status change is pushed back (support_reply).
 * Status flow: Open → In progress → Awaiting you → Resolved → Closed.
 */
import { run, supabase } from "../../lib/supabase";
import { errorMessage, fromSupabase } from "../../lib/errors";
import { siteRequest } from "../../lib/http";
import { compressPhoto, type DraftPhoto } from "../listings/api";

export const SUPPORT_CATEGORIES = [
  { value: "general", label: "General question" },
  { value: "account", label: "My account" },
  { value: "technical", label: "App problem" },
  { value: "business", label: "Business listing" },
  { value: "advertising", label: "Advertising" },
  { value: "news", label: "News and corrections" },
  { value: "privacy", label: "Privacy" },
  { value: "other", label: "Something else" },
] as const;
export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number]["value"];

export type TicketStatus = "open" | "in_progress" | "awaiting_customer" | "resolved" | "closed";
export type TicketSummary = { id: string; reference: string; subject: string; category: string; status: TicketStatus; created_at: string; last_message_at: string; unread: boolean };
export type TicketMessage = { id: string; author: "customer" | "staff" | "ai" | "system"; body: string; attachments: string[]; at: string };
export type Ticket = Omit<TicketSummary, "unread" | "last_message_at"> & { messages: TicketMessage[] };

export const TICKET_STATUS: Record<TicketStatus, { label: string; tone: "info" | "warning" | "success" | "neutral" }> = {
  open: { label: "Open", tone: "info" },
  in_progress: { label: "In progress", tone: "info" },
  awaiting_customer: { label: "Awaiting you", tone: "warning" },
  resolved: { label: "Resolved", tone: "success" },
  closed: { label: "Closed", tone: "neutral" },
};

export const ticketStatus = (status: string) => TICKET_STATUS[status as TicketStatus] ?? { label: status, tone: "neutral" as const };
export const categoryLabel = (value: string) => SUPPORT_CATEGORIES.find((c) => c.value === value)?.label ?? value;

export async function fetchTickets(): Promise<TicketSummary[]> {
  const list = await run<TicketSummary[]>("support_tickets", supabase().rpc("member_support_tickets"));
  return Array.isArray(list) ? list : [];
}

export async function fetchTicket(id: string): Promise<Ticket | null> {
  const ticket = await run<Ticket | null>("support_ticket", supabase().rpc("member_support_ticket", { p_ticket_id: id }));
  return ticket && typeof ticket === "object" ? { ...ticket, messages: Array.isArray(ticket.messages) ? ticket.messages : [] } : null;
}

/** Uploads photos one by one; returns the stored keys (media/support/...). Throws on the first failure. */
export async function uploadSupportPhotos(accessToken: string, photos: DraftPhoto[]): Promise<string[]> {
  const keys: string[] = [];
  for (const photo of photos) {
    const data = await compressPhoto(photo, 1600, 0.75);
    const result = await siteRequest<{ ok?: boolean; key?: string; error?: string }>("/api/mobile/support/photo", {
      method: "POST", accessToken, body: { data }, timeoutMs: 45_000, retries: 1, source: "support_photo",
    });
    if (!result.ok || !result.data?.ok || !result.data.key) throw new Error(result.data?.error ?? "A photo could not be attached. Please try again.");
    keys.push(result.data.key);
  }
  return keys;
}

const NAMED = /^(too_many_tickets|ticket_fields_invalid|email_required|ticket_closed|member_not_active|invalid_attachments|not_ticket_owner|reply_invalid)$/;

/** Like run(), but keeps the database's named refusal so the screen can explain it. */
async function call<T>(source: string, name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error, status } = await supabase().rpc(name, args);
  if (error) {
    if (NAMED.test(error.message ?? "")) throw new Error(error.message);
    throw fromSupabase(error, source, status);
  }
  return data as T;
}

export async function openTicket(category: SupportCategory, subject: string, message: string, attachments: string[]): Promise<{ id: string; reference: string }> {
  return call<{ id: string; reference: string }>("support_open", "member_support_open", { p_category: category, p_subject: subject, p_message: message, p_attachments: attachments });
}

export async function replyTicket(id: string, body: string, attachments: string[], resolve = false): Promise<void> {
  await call("support_reply", "member_support_reply", { p_ticket_id: id, p_body: body, p_attachments: attachments, p_resolve: resolve });
}

/** Friendly text for the database refusals. */
export function supportErrorText(error: unknown): string {
  const message = error instanceof Error && !("kind" in error) ? error.message : "";
  if (/too_many_tickets/.test(message)) return "You have opened several tickets in the last hour. Please wait a little, or reply on an open ticket.";
  if (/ticket_fields_invalid/.test(message)) return "Write a subject (3 or more characters) and a message (5 or more).";
  if (/email_required/.test(message)) return "Your account needs an email address so the team can reach you.";
  if (/ticket_closed/.test(message)) return "This ticket is closed. Open a new one if you still need help.";
  if (/member_not_active/.test(message)) return "Your account can't open tickets right now.";
  if (/invalid_attachments/.test(message)) return "One of the photos could not be attached. Remove it and try again.";
  if (message && message.length < 160 && !/^[a-z_]+$/.test(message)) return message;
  return errorMessage(error);
}
