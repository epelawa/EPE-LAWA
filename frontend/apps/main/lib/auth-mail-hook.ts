import { Webhook } from "standardwebhooks";
import { createHash } from "node:crypto";

export type OutgoingMessage = { to: string; subject: string; text: string; html: string; idempotencyKey: string };
export type ResendMailConfig = { apiKey: string; from: string };
type RecordValue = Record<string, unknown>;
const subjects: Record<string, string> = {
  signup: "Confirm your EPE LAWA account", recovery: "Reset your EPE LAWA password",
  invite: "Your EPE LAWA invitation", magiclink: "Your EPE LAWA sign-in link",
  email_change: "Confirm your EPE LAWA email change", reauthentication: "Your EPE LAWA verification code",
};
function record(v: unknown): RecordValue { if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("invalid payload"); return v as RecordValue; }
function str(v: unknown): string { if (typeof v !== "string") throw new Error("invalid payload"); return v; }
function email(v: unknown): string { const s = str(v); if (s.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s)) throw new Error("invalid email"); return s; }
function escape(s: string): string { return s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!)); }

/** Verify before inspecting any user input; the library enforces a five-minute timestamp window. */
export function verifyAuthMail(body: string, headers: Record<string, string>, secret: string): unknown {
  const key = secret.startsWith("v1,") ? secret.slice(3) : secret;
  if (!/^whsec_[A-Za-z0-9+/]+={0,2}$/.test(key) || Buffer.from(key.slice(6), "base64").length < 24) throw new Error("invalid secret");
  return new Webhook(key).verify(body, headers);
}

/** Branded HTML5 email shell: navy header band, white content card, quiet footer. */
export function emailShell(title: string, bodyHtml: string, note?: string): string {
  return `<div style="margin:0;padding:24px 12px;background:#eef2fa;font-family:Arial,Helvetica,sans-serif">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:auto;background:#101b33;border-radius:14px 14px 0 0;overflow:hidden"><tr><td style="padding:22px 28px;background:#101b33"><table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr><td style="vertical-align:middle"><img src="https://epelawa.com/brand-logo.png" alt="EPE LAWA" width="36" height="32" style="display:inline-block;vertical-align:middle" /></td><td align="right" style="color:#a7c5f5;font-size:12px;font-weight:bold;letter-spacing:2px;vertical-align:middle">THE VOICE OF EPE DIVISION</td></tr></table></td></tr></table>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:auto;background:#ffffff;border-radius:0 0 14px 14px"><tr><td style="padding:28px"><h1 style="margin:0 0 16px;font-size:21px;color:#17264a">${escape(title)}</h1>${bodyHtml}</td></tr><tr><td style="padding:14px 28px;border-top:1px solid #e3eaf6;color:#8a90a2;font-size:12px">${escape(note ?? "You are receiving this because of activity on your EPE LAWA account or enquiry.")}<br />© EPE LAWA · Rooted in Epe. Connected everywhere.</td></tr></table>
</div>`;
}

/** Render all supported Auth actions, including both secure-email-change recipients. */
export function renderAuthMessages(payload: unknown, projectUrl: string, allowedOrigin: string): OutgoingMessage[] {
  const root = record(payload), user = record(root.user), data = record(root.email_data);
  const action = str(data.email_action_type);
  if (!Object.hasOwn(subjects, action)) throw new Error("unsupported action");
  const project = new URL(projectUrl), allowed = new URL(allowedOrigin);
  if (project.protocol !== "https:" || project.username || project.password || project.pathname !== "/" || project.search || project.hash || allowed.protocol !== "https:" || allowed.username || allowed.password || allowed.pathname !== "/" || allowed.search || allowed.hash) throw new Error("invalid configuration");
  const redirect = action === "reauthentication" ? null : new URL(str(data.redirect_to));
  if (redirect && (redirect.origin !== allowed.origin || redirect.username || redirect.password)) throw new Error("invalid redirect");
  const make = (recipient: string, token: unknown, hash: unknown): OutgoingMessage => {
    const code = str(token);
    if (!/^\d{6,8}$/.test(code)) throw new Error("invalid token");
    let link = "";
    if (action !== "reauthentication") {
      const h = str(hash);
      if (!/^[a-f0-9]{32,128}$/i.test(h)) throw new Error("invalid token hash");
      const url = new URL("/auth/v1/verify", project.origin);
      url.search = new URLSearchParams({ token: h, type: action, redirect_to: redirect!.href }).toString();
      link = url.href;
    }
    const subject = subjects[action];
    const text = `${subject}\n\nYour verification code: ${code}${link ? `\n\nContinue securely: ${link}` : ""}\n\nIf you did not request this, you can ignore this email.\n\nEPE LAWA`;
    const html = emailShell(subject, `
      <p style="margin:0 0 16px">Your verification code:</p>
      <p style="margin:0 0 16px;font-size:28px;font-weight:bold;letter-spacing:4px">${escape(code)}</p>
      ${link ? `<p style="margin:0 0 16px"><a href="${escape(link)}" style="display:inline-block;padding:12px 22px;background:#477fe0;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:bold">Continue securely</a></p>` : ""}
      <p style="margin:0;color:#5a6b8c">If you did not request this, you can ignore this email.</p>`);
    // Stable across hook retries, distinct across recipients and token pairs; never log it.
    const idempotencyKey = `auth/${createHash("sha256").update(JSON.stringify([action, recipient, code, hash])).digest("hex")}`;
    return { to: recipient, subject, text, html, idempotencyKey };
  };
  if (action !== "email_change") return [make(email(user.email), data.token, data.token_hash)];
  const newEmail = email(user.new_email);
  if (data.token_new && data.token_hash_new) return [make(email(user.email), data.token, data.token_hash_new), make(newEmail, data.token_new, data.token_hash)];
  return [make(newEmail, data.token || data.token_new, data.token_hash)];
}

function senderUsesEpeLawaDomain(from: string): boolean {
  const value = from.trim();
  const mailbox = /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@epelawa\.com$/i;
  const namedMailbox = /^(?:[^<>,"\r\n]+|"[^",\r\n]+")\s*<[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@epelawa\.com>$/i;
  return mailbox.test(value) || namedMailbox.test(value);
}

/** The sender every EPE LAWA email uses unless AUTH_EMAIL_FROM overrides it (not a secret). */
export const DEFAULT_SENDER = "EPE LAWA <hello@epelawa.com>";

/**
 * AUTH_EMAIL_FROM may be a full sender ("EPE LAWA <hello@epelawa.com>") or,
 * as production had it, just a display name ("EPE LAWA"). A name alone gets
 * the hello@epelawa.com mailbox; anything with an address is used as given
 * (and must still be @epelawa.com).
 */
export function senderFrom(value: string | undefined): string {
  const raw = value?.trim();
  if (!raw) return DEFAULT_SENDER;
  if (raw.includes("@")) return raw;
  const name = raw.replace(/[<>",\r\n]/g, "").trim().slice(0, 60);
  return `${name || "EPE LAWA"} <hello@epelawa.com>`;
}

export function outgoingMailConfig(env: NodeJS.ProcessEnv): ResendMailConfig {
  const apiKey = env.RESEND_API_KEY?.trim();
  const from = senderFrom(env.AUTH_EMAIL_FROM);
  if (!apiKey || /[\r\n]/.test(apiKey)) throw new MailDeliveryError("config", 0, "missing_api_key", "RESEND_API_KEY is not set");
  if (/[\r\n]/.test(from) || !senderUsesEpeLawaDomain(from)) throw new MailDeliveryError("config", 0, "invalid_sender", "sender must use @epelawa.com");
  return { apiKey, from };
}

export function mailIdempotencyKey(namespace: string, ...parts: string[]): string {
  return `${namespace}/${createHash("sha256").update(JSON.stringify(parts)).digest("hex")}`;
}

/**
 * Why a message was not sent. `code` is Resend's error name (for example
 * validation_error when the domain is not verified); `detail` is Resend's own
 * message, trimmed. Neither ever contains the API key or the email body.
 */
export class MailDeliveryError extends Error {
  constructor(readonly stage: "config" | "provider" | "network", readonly status: number, readonly code: string, readonly detail: string) {
    super(`mail ${stage} failure: ${status} ${code}`);
    this.name = "MailDeliveryError";
  }
}

function safeDetail(value: unknown): string {
  return typeof value === "string" ? value.replace(/re_[A-Za-z0-9_]+/g, "re_…").replace(/\s+/g, " ").slice(0, 240) : "";
}

export async function deliverResendMessage(message: OutgoingMessage, config: ResendMailConfig, fetcher: typeof fetch = fetch): Promise<{ id: string | null }> {
  if (!config.apiKey || /[\r\n]/.test(config.apiKey) || !config.from || /[\r\n]/.test(config.from) || !senderUsesEpeLawaDomain(config.from)) throw new MailDeliveryError("config", 0, "invalid_config", "invalid mail configuration");
  let response: Response;
  try {
    response = await fetcher("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json", "Idempotency-Key": message.idempotencyKey },
      body: JSON.stringify({ from: config.from, to: [message.to], subject: message.subject, text: message.text, html: message.html }),
      signal: AbortSignal.timeout(8000),
    });
  } catch (cause) {
    const failure = new MailDeliveryError("network", 0, cause instanceof Error && cause.name === "TimeoutError" ? "timeout" : "network_error", "could not reach the mail provider");
    await recordMailEvent(message, `mail_failed:network:${failure.code}`, null);
    throw failure;
  }
  const body = (await response.json().catch(() => null)) as { id?: unknown; name?: unknown; message?: unknown } | null;
  if (!response.ok) {
    const failure = new MailDeliveryError("provider", response.status, typeof body?.name === "string" ? body.name.slice(0, 40) : "http_error", safeDetail(body?.message));
    await recordMailEvent(message, `mail_failed:${response.status}:${failure.code}`.slice(0, 40), null);
    throw failure;
  }
  const id = typeof body?.id === "string" ? body.id : null;
  await recordMailEvent(message, "mail_sent", id);
  return { id };
}

/**
 * What kind of email this was, from its idempotency key namespace
 * ("newsletter/…", "business-ack/…", "support/…"): shown on the admin Emails
 * page. Account emails sent by lib/auth-email ("auth-v2/…") record their own
 * richer events, so they are not counted twice.
 */
export function mailPurpose(idempotencyKey: string): string | null {
  const namespace = idempotencyKey.split("/")[0]?.toLowerCase() ?? "";
  if (!namespace || namespace === "auth-v2") return null;
  if (namespace === "auth") return "account";
  const head = namespace.split("-")[0] ?? namespace;
  return (head === "ai" ? "ai_reply" : head).replace(/[^a-z0-9_]/g, "").slice(0, 20) || "other";
}

/**
 * Counts every email EPE LAWA sends through Resend on the admin Emails page
 * (and lets the delivery webhook match delivered/bounced back to it).
 * Fire-and-forget with a short timeout: logging can never block or fail a send.
 * The address is hashed in the database; the body, codes and links are never stored.
 */
async function recordMailEvent(message: OutgoingMessage, event: string, providerId: string | null): Promise<void> {
  const purpose = mailPurpose(message.idempotencyKey);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim(), key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!purpose || !url || !key || !/^https:\/\//.test(url)) return;
  try {
    await fetch(`${url.replace(/\/+$/, "")}/rest/v1/rpc/auth_email_log`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_event: event, p_purpose: purpose, p_user_id: null, p_email: message.to, p_ip_hash: null, p_provider_id: providerId }),
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // Tracking is best-effort.
  }
}
