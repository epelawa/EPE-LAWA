import "server-only";
import { Webhook } from "standardwebhooks";

/**
 * Resend delivery webhooks (Svix-signed). Only the event type and Resend's
 * message id are used; the payload's addresses and subject are ignored.
 */

const EVENTS: Record<string, string> = {
  "email.delivered": "mail_delivered",
  "email.bounced": "mail_bounced",
  "email.complained": "mail_complained",
  "email.delivery_delayed": "mail_delayed",
};

export type ResendEvent = { event: string; providerId: string };

export function resendWebhookSecret(env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = env.RESEND_WEBHOOK_SECRET?.trim();
  if (!raw || !/^whsec_[A-Za-z0-9+/]+={0,2}$/.test(raw) || Buffer.from(raw.slice(6), "base64").length < 24) return null;
  return raw;
}

/** Throws when the signature or timestamp (five-minute window) is wrong. */
export function verifyResendWebhook(body: string, headers: Headers, secret: string): unknown {
  return new Webhook(secret).verify(body, {
    "webhook-id": headers.get("svix-id") ?? headers.get("webhook-id") ?? "",
    "webhook-timestamp": headers.get("svix-timestamp") ?? headers.get("webhook-timestamp") ?? "",
    "webhook-signature": headers.get("svix-signature") ?? headers.get("webhook-signature") ?? "",
  });
}

/** The tracked event, or null for events EPE LAWA does not record. */
export function resendEvent(payload: unknown): ResendEvent | null {
  if (!payload || typeof payload !== "object") return null;
  const root = payload as { type?: unknown; data?: unknown };
  const event = typeof root.type === "string" ? EVENTS[root.type] : undefined;
  const data = root.data && typeof root.data === "object" ? (root.data as { email_id?: unknown }) : {};
  const providerId = typeof data.email_id === "string" && /^[A-Za-z0-9_-]{6,64}$/.test(data.email_id) ? data.email_id : null;
  return event && providerId ? { event, providerId } : null;
}
