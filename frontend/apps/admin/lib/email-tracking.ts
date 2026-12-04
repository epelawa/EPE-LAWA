/** Shapes and labels for the admin Emails page (admin_email_overview). */

export type EmailOverview = {
  since: string;
  counts: { sent: number; delivered: number; bounced: number; delayed: number; failed: number; queued_events: number; issued: number; confirmed: number };
  /** Sent / delivered / failed per email type (newsletter, support, account …). */
  by_purpose?: Array<{ purpose: string; sent: number; delivered: number; failed: number }>;
  queue: { queued: number; failed: number; sent: number };
  queue_rows: Array<{ id: number; kind: string; status: string; attempts: number; last_error: string | null; queued_at: string; sent_at: string | null; recipient: string }>;
  events: Array<{ id: number; event: string; purpose: string | null; created_at: string; tracked: boolean; who: string }>;
  can_send: boolean;
};

const KIND_LABEL: Record<string, string> = {
  verify: "Verification code", existing: "Existing-account notice", reset: "Password reset",
  invite: "Staff invitation", welcome: "Welcome", changed: "Password changed",
};

export function queueKindLabel(kind: string): string {
  return KIND_LABEL[kind] ?? kind;
}

const EVENT_LABEL: Record<string, string> = {
  issued: "Code/link issued", mail_sent: "Sent", mail_delivered: "Delivered", mail_bounced: "Bounced",
  mail_complained: "Marked as spam", mail_delayed: "Delayed", mail_queued: "Queued",
  link_ok: "Link used", sessions_revoked: "Sessions signed out",
};

const PURPOSE_LABEL: Record<string, string> = {
  verify: "Verification codes", reset: "Password resets", invite: "Staff invitations", welcome: "Welcome emails", changed: "Security notices",
  account: "Account (sign-up / login links)", newsletter: "Newsletter", digest: "News digest", support: "Support tickets", enquiry: "Enquiries",
  business: "Business directory", event: "Events", history: "Ìtàn Ilú Mi", ai_reply: "AI assistant replies", health: "Health check", other: "Other",
};

export function emailPurposeLabel(purpose: string | null): string {
  if (!purpose) return "Other";
  return PURPOSE_LABEL[purpose] ?? purpose.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

export function emailEventLabel(event: string): string {
  if (event.startsWith("mail_failed")) {
    const [, status, code] = event.split(":");
    return `Failed${status ? ` (${[status, code].filter(Boolean).join(" ")})` : ""}`;
  }
  return EVENT_LABEL[event] ?? event.replace(/_/g, " ");
}

export function emailEventTone(event: string): "neutral" | "success" | "warning" | "danger" {
  if (event === "mail_delivered" || event === "link_ok" || event === "mail_sent") return "success";
  if (event.startsWith("mail_failed") || event === "mail_bounced" || event === "mail_complained") return "danger";
  if (event === "mail_queued" || event === "mail_delayed") return "warning";
  return "neutral";
}

/** The next 00:00 in Lagos (UTC+1 all year), when the queue is sent. */
export function nextLagosMidnight(now: Date = new Date()): Date {
  const lagos = new Date(now.getTime() + 3600_000);
  const next = Date.UTC(lagos.getUTCFullYear(), lagos.getUTCMonth(), lagos.getUTCDate() + 1) - 3600_000;
  return new Date(next);
}
