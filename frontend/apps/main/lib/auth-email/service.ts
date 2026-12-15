import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { formAdminClient, formClientKey } from "../form-server";
import { deliverResendMessage, MailDeliveryError, mailIdempotencyKey, outgoingMailConfig } from "../auth-mail-hook";
import { createClient } from "../supabase";
import { siteUrl } from "../site";
import {
  CODE_TTL_SECONDS, DEVICE_CODE_TTL_SECONDS, INVITE_LINK_TTL_SECONDS, RESET_CODE_TTL_SECONDS, RESET_LINK_TTL_SECONDS, SIGNUP_LINK_TTL_SECONDS,
  codeDigest, linkDigest, newCode, newLinkToken, validCodeShape, validLinkShape, type TokenPurpose,
} from "./crypto";
import { deviceApprovedEmail, deviceCodeEmail, existingAccountEmail, passwordChangedEmail, resetEmail, verificationEmail, welcomeEmail, type RenderedEmail } from "./templates";

/**
 * EPE LAWA's own auth email flows. Supabase Auth keeps the identities; this
 * module issues codes/links, sends them through Resend, and applies the result
 * with service-role admin calls. Nothing here returns a code or token to a
 * caller, and nothing logs one.
 */

export type AccountRow = { id: string; confirmed: boolean; displayName: string | null; hasPassword: boolean };
export type SendOutcome = { status: "sent" | "cooldown" | "limited" | "failed"; retryAfter?: number };
/** The credentials of one sign-up attempt, stored on its own challenge and applied only once that challenge is used. */
export type SignupAttempt = { passwordHash: string; meta: { handle?: string; display_name?: string } | null };
export type CodeOutcome = { status: "ok"; userId: string; email: string; attempt?: SignupAttempt } | { status: "invalid"; remaining?: number } | { status: "expired" | "locked" | "unavailable" };
export type LinkState = "ok" | "used" | "expired" | "invalid" | "unavailable";

export function authAdmin(): SupabaseClient {
  return formAdminClient();
}

export async function requestIpHash(): Promise<string | null> {
  try { return await formClientKey(); } catch { return null; }
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export async function lookupAccount(db: SupabaseClient, email: string): Promise<AccountRow | null> {
  const { data, error } = await db.rpc("auth_user_lookup", { p_email: email });
  if (error) throw new Error("account lookup unavailable");
  const row = Array.isArray(data) ? record(data[0]) : record(data);
  if (typeof row.user_id !== "string") return null;
  return {
    id: row.user_id,
    confirmed: row.confirmed === true,
    displayName: typeof row.display_name === "string" ? row.display_name : null,
    hasPassword: row.has_password === true,
  };
}

/** Short, secret-free reason for the audit log, e.g. "mail_failed:403:validation_error". */
export function failureEvent(error: unknown): string {
  if (error instanceof MailDeliveryError) return `mail_failed:${error.status || error.stage}:${error.code}`.slice(0, 40);
  return "mail_failed:unknown";
}

export type QueueKind = "verify" | "existing" | "reset" | "invite" | "welcome" | "changed";
/** Set when a queued email is being sent: no re-queue, no settle (the queue runner records the result). */
export type DeliverOptions = { fromQueue?: boolean; /** App-requested reset: include a 6-digit code as well as the link. */ withCode?: boolean };

/**
 * Failures that may clear on their own (quota, outage, network, sender/API
 * configuration) go to the overnight queue. A rejected recipient (400/404/422)
 * would fail again, so it is only logged.
 */
export function queueableFailure(error: unknown): boolean {
  if (!(error instanceof MailDeliveryError)) return true;
  if (error.stage !== "provider") return true;
  return ![400, 404, 422].includes(error.status);
}

async function deliver(db: SupabaseClient, to: string, email: RenderedEmail, keyParts: [QueueKind, ...string[]], purpose: TokenPurpose, options: DeliverOptions = {}): Promise<boolean> {
  try {
    const result = await deliverResendMessage({ to, ...email, idempotencyKey: mailIdempotencyKey("auth-v2", ...keyParts) }, outgoingMailConfig(process.env));
    await logEvent(db, "mail_sent", purpose, to, result.id);
    if (!options.fromQueue) await db.rpc("auth_email_queue_settle", { p_kind: keyParts[0], p_email: to }).then(() => undefined, () => undefined);
    return true;
  } catch (error) {
    const detail = error instanceof MailDeliveryError ? error.detail : "";
    console.error("auth email delivery failed", { kind: keyParts[0], reason: failureEvent(error), detail });
    await logEvent(db, failureEvent(error), purpose, to);
    if (!options.fromQueue && queueableFailure(error)) {
      await db.rpc("auth_email_enqueue", { p_kind: keyParts[0], p_email: to, p_reason: failureEvent(error) }).then(() => undefined, () => undefined);
    }
    return false;
  }
}

async function logEvent(db: SupabaseClient, event: string, purpose: TokenPurpose, email: string, providerId: string | null = null): Promise<void> {
  const args: Record<string, unknown> = { p_event: event, p_purpose: purpose, p_user_id: null, p_email: email, p_ip_hash: null };
  if (providerId) args.p_provider_id = providerId;
  await db.rpc("auth_email_log", args).then(() => undefined, () => undefined);
}

function link(path: string, token: string): string {
  const url = new URL(path, siteUrl);
  url.searchParams.set("token", token);
  return url.toString();
}

async function issue(db: SupabaseClient, input: { userId: string | null; email: string; purpose: TokenPurpose; codeHash: string | null; linkHash: string | null; codeTtl: number; linkTtl: number | null }): Promise<SendOutcome & { ok: boolean; id?: string }> {
  const { data, error } = await db.rpc("auth_email_token_issue", {
    p_user_id: input.userId, p_email: input.email, p_purpose: input.purpose,
    p_code_hash: input.codeHash, p_link_hash: input.linkHash,
    p_code_ttl_seconds: input.codeTtl, p_link_ttl_seconds: input.linkTtl,
    p_ip_hash: await requestIpHash(),
  });
  const result = record(data);
  if (error) return { ok: false, status: "failed" };
  const retryAfter = typeof result.retry_after === "number" ? result.retry_after : undefined;
  if (result.status === "cooldown") return { ok: false, status: "cooldown", retryAfter };
  if (result.status === "limited") return { ok: false, status: "limited", retryAfter };
  return result.status === "ok" ? { ok: true, status: "sent", id: typeof result.id === "string" ? result.id : undefined } : { ok: false, status: "failed" };
}

/**
 * The email never left: drop the token so it cannot be used and does not
 * start the 60-second cooldown (otherwise a retry would show the code screen
 * for an email that was never sent).
 */
async function discard(db: SupabaseClient, id: string | undefined): Promise<void> {
  if (!id) return;
  await db.from("auth_email_tokens").delete().eq("id", id).then(() => undefined, () => undefined);
}

/**
 * A 6-digit code and a one-tap link in one email. Older codes stop working.
 *
 * `attempt` carries a new sign-up's password and profile details. They are bound
 * to this challenge only (hashed in the database) and applied when its code or
 * link is used; the account itself is not touched before the email is proven.
 * Without `attempt` (a resend) the latest attempt's credentials move to the new
 * challenge, so a resend can never introduce different ones.
 */
export async function sendSignupVerification(
  db: SupabaseClient,
  account: { id: string; email: string; name: string | null },
  options: DeliverOptions = {},
  attempt?: { password: string; handle: string; displayName: string },
): Promise<SendOutcome> {
  const email = account.email.toLowerCase();
  const code = newCode();
  const token = newLinkToken();
  const issued = await issue(db, {
    userId: account.id, email, purpose: "signup",
    codeHash: codeDigest("signup", email, code), linkHash: linkDigest("signup", token),
    codeTtl: CODE_TTL_SECONDS, linkTtl: SIGNUP_LINK_TTL_SECONDS,
  });
  if (!issued.ok) return issued;
  if (attempt) {
    const { data: staged, error } = await db.rpc("auth_signup_attempt_stage", { p_token_id: issued.id ?? null, p_user_id: account.id, p_password: attempt.password, p_meta: { handle: attempt.handle, display_name: attempt.displayName } });
    if (error || staged !== true) {
      await discard(db, issued.id);
      return { status: "failed" };
    }
  } else {
    // Older challenges (before this binding) carry nothing to move; then nothing is applied on use.
    await db.rpc("auth_signup_attempt_carry", { p_token_id: issued.id ?? null, p_user_id: account.id }).then(() => undefined, () => undefined);
  }
  const sent = await deliver(db, email, verificationEmail({ name: account.name, code, link: link("/auth/confirm", token), codeTtlSeconds: CODE_TTL_SECONDS, linkTtlSeconds: SIGNUP_LINK_TTL_SECONDS }), ["verify", email, token], "signup", options);
  if (!sent) await discard(db, issued.id);
  return sent ? { status: "sent", retryAfter: 60 } : { status: "failed" };
}

/** Sent instead of a code when the address already has a confirmed account (no enumeration on screen). */
export async function sendExistingAccountNotice(db: SupabaseClient, account: { id: string; email: string; name: string | null }, options: DeliverOptions = {}): Promise<SendOutcome> {
  const email = account.email.toLowerCase();
  const issued = await issue(db, { userId: account.id, email, purpose: "notice", codeHash: null, linkHash: null, codeTtl: 60, linkTtl: null });
  if (!issued.ok) return issued;
  const sent = await deliver(db, email, existingAccountEmail({ name: account.name, signInUrl: new URL("/login", siteUrl).toString(), resetUrl: new URL("/forgot-password", siteUrl).toString() }), ["existing", email, String(Date.now())], "notice", options);
  if (!sent) await discard(db, issued.id);
  return sent ? { status: "sent", retryAfter: 60 } : { status: "failed" };
}

export async function sendPasswordReset(db: SupabaseClient, account: { id: string; email: string; name: string | null }, invite = false, options: DeliverOptions = {}): Promise<SendOutcome> {
  const email = account.email.toLowerCase();
  const purpose: TokenPurpose = invite ? "invite" : "reset";
  const ttl = invite ? INVITE_LINK_TTL_SECONDS : RESET_LINK_TTL_SECONDS;
  const token = newLinkToken();
  // One token row carries both: whichever is used first (code in the app, link on the web) spends it.
  const code = !invite && options.withCode ? newCode() : null;
  const issued = await issue(db, {
    userId: account.id, email, purpose,
    codeHash: code ? codeDigest(purpose, email, code) : null, linkHash: linkDigest(purpose, token),
    codeTtl: code ? RESET_CODE_TTL_SECONDS : 60, linkTtl: ttl,
  });
  if (!issued.ok) return issued;
  const target = link("/auth/reset", token) + (invite ? "&invite=1" : "");
  const rendered = resetEmail({ name: account.name, link: target, ttlSeconds: ttl, invite, ...(code ? { code, codeTtlSeconds: RESET_CODE_TTL_SECONDS } : {}) });
  const sent = await deliver(db, email, rendered, [invite ? "invite" : "reset", email, token], purpose, options);
  if (!sent) await discard(db, issued.id);
  return sent ? { status: "sent" } : { status: "failed" };
}

export async function consumeSignupCode(db: SupabaseClient, email: string, code: string): Promise<CodeOutcome> {
  return consumeCode(db, "signup", email, code);
}

/** The 6-digit code from an app-requested reset email (same lockout rules as signup codes). */
export async function consumeResetCode(db: SupabaseClient, email: string, code: string): Promise<CodeOutcome> {
  return consumeCode(db, "reset", email, code);
}

async function consumeCode(db: SupabaseClient, purpose: "signup" | "reset", email: string, code: string): Promise<CodeOutcome> {
  const clean = email.trim().toLowerCase();
  if (!validCodeShape(code)) return { status: "invalid" };
  const { data, error } = await db.rpc("auth_email_code_consume", { p_email: clean, p_purpose: purpose, p_code_hash: codeDigest(purpose, clean, code), p_ip_hash: await requestIpHash() });
  if (error) return { status: "unavailable" };
  const result = record(data);
  if (result.status === "ok" && typeof result.user_id === "string") return { status: "ok", userId: result.user_id, email: clean, attempt: attemptFrom(result) };
  if (result.status === "expired" || result.status === "locked") return { status: result.status };
  return { status: "invalid", remaining: typeof result.remaining === "number" ? result.remaining : undefined };
}

export async function peekLink(db: SupabaseClient, purpose: TokenPurpose, token: string): Promise<LinkState> {
  if (!validLinkShape(token)) return "invalid";
  const { data, error } = await db.rpc("auth_email_link_peek", { p_purpose: purpose, p_link_hash: linkDigest(purpose, token) });
  if (error) return "unavailable";
  const status = record(data).status;
  return status === "ok" || status === "used" || status === "expired" ? status : "invalid";
}

/** The bound credentials returned by a used signup challenge (bcrypt only). */
export function attemptFrom(result: Record<string, unknown>): SignupAttempt | undefined {
  const hash = result.password_hash;
  if (typeof hash !== "string" || !/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(hash)) return undefined;
  const raw = result.meta && typeof result.meta === "object" ? (result.meta as Record<string, unknown>) : null;
  const meta = raw ? {
    ...(typeof raw.handle === "string" ? { handle: raw.handle } : {}),
    ...(typeof raw.display_name === "string" ? { display_name: raw.display_name } : {}),
  } : null;
  return { passwordHash: hash, meta };
}

export async function consumeLink(db: SupabaseClient, purpose: TokenPurpose, token: string): Promise<{ status: "ok"; userId: string; email: string; attempt?: SignupAttempt } | { status: "invalid" | "unavailable" }> {
  if (!validLinkShape(token)) return { status: "invalid" };
  const { data, error } = await db.rpc("auth_email_link_consume", { p_purpose: purpose, p_link_hash: linkDigest(purpose, token), p_ip_hash: await requestIpHash() });
  if (error) return { status: "unavailable" };
  const result = record(data);
  return result.status === "ok" && typeof result.user_id === "string" && typeof result.email === "string"
    ? { status: "ok", userId: result.user_id, email: result.email, attempt: purpose === "signup" ? attemptFrom(result) : undefined }
    : { status: "invalid" };
}

/**
 * Confirm the email and, in the same call, apply the credentials of the attempt
 * whose challenge was just used (never those of a later or earlier attempt).
 */
export async function markConfirmed(db: SupabaseClient, userId: string, attempt?: SignupAttempt): Promise<boolean> {
  // Supabase Auth's admin update ignores `password_hash` (only admin create takes it),
  // so the chosen password is applied by auth_signup_password_apply, which only accepts
  // the hash bound to this account's just-used sign-up challenge.
  if (attempt) {
    const { data, error } = await db.rpc("auth_signup_password_apply", { p_user_id: userId, p_password_hash: attempt.passwordHash });
    if (error || data !== true) return false;
  }
  const { error } = await db.auth.admin.updateUserById(userId, {
    email_confirm: true,
    ...(attempt?.meta ? { user_metadata: attempt.meta } : {}),
  });
  return !error;
}

/**
 * Sign the visitor in after they proved control of the inbox, without a
 * password: an admin-generated one-time link hash (never emailed) is verified
 * straight away by this server, which sets the session cookies.
 */
export async function startSession(db: SupabaseClient, email: string): Promise<boolean> {
  try {
    const { data, error } = await db.auth.admin.generateLink({ type: "magiclink", email });
    const hashed = data?.properties?.hashed_token;
    if (error || !hashed) return false;
    const supabase = await createClient();
    const first = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: hashed });
    return !first.error;
  } catch {
    return false;
  }
}

export async function revokeSessions(db: SupabaseClient, userId: string): Promise<void> {
  await db.rpc("auth_revoke_user_sessions", { p_user_id: userId });
}

export async function sendWelcome(email: string, name: string | null, options: DeliverOptions = {}): Promise<boolean> {
  return deliver(authAdmin(), email, welcomeEmail({ name, dashboardUrl: new URL("/dashboard", siteUrl).toString() }), ["welcome", email], "notice", options);
}

export async function sendPasswordChanged(email: string, name: string | null, options: DeliverOptions = {}): Promise<boolean> {
  return deliver(authAdmin(), email, passwordChangedEmail({ name, when: new Date(), resetUrl: new URL("/forgot-password", siteUrl).toString() }), ["changed", email, String(Date.now())], "notice", options);
}

/** Binds a new-phone code to the phone it was sent for: the device id is part of the hashed value. */
function deviceCodeDigest(email: string, deviceId: number, code: string): string {
  return codeDigest("device", email, `${deviceId}:${code}`);
}

/**
 * A 6-digit code that approves one waiting phone for encrypted chats. Same rules
 * as every other auth code: one live code, 60 s between sends, 6 an hour, 10
 * minutes to use it, 5 wrong tries. Never queued for later — a late code is useless.
 */
export async function sendDeviceCode(db: SupabaseClient, account: { id: string; email: string; name: string | null }, deviceId: number, deviceName: string): Promise<SendOutcome> {
  const email = account.email.trim().toLowerCase();
  const code = newCode();
  const issued = await issue(db, { userId: account.id, email, purpose: "device", codeHash: deviceCodeDigest(email, deviceId, code), linkHash: null, codeTtl: DEVICE_CODE_TTL_SECONDS, linkTtl: null });
  if (!issued.ok) return { status: issued.status === "sent" ? "failed" : issued.status, retryAfter: issued.retryAfter };
  const sent = await deliver(db, email, deviceCodeEmail({ name: account.name, code, device: deviceName, ttlSeconds: DEVICE_CODE_TTL_SECONDS }), ["verify", "device", email, String(deviceId), code], "device", { fromQueue: true });
  if (!sent) {
    await discard(db, issued.id);
    return { status: "failed" };
  }
  return { status: "sent" };
}

export async function consumeDeviceCode(db: SupabaseClient, email: string, deviceId: number, code: string): Promise<CodeOutcome> {
  const clean = email.trim().toLowerCase();
  if (!validCodeShape(code)) return { status: "invalid" };
  const { data, error } = await db.rpc("auth_email_code_consume", { p_email: clean, p_purpose: "device", p_code_hash: deviceCodeDigest(clean, deviceId, code), p_ip_hash: await requestIpHash() });
  if (error) return { status: "unavailable" };
  const result = record(data);
  if (result.status === "ok" && typeof result.user_id === "string") return { status: "ok", userId: result.user_id, email: clean };
  if (result.status === "expired" || result.status === "locked") return { status: result.status };
  return { status: "invalid", remaining: typeof result.remaining === "number" ? result.remaining : undefined };
}

export async function sendDeviceApproved(email: string, name: string | null, deviceName: string): Promise<boolean> {
  return deliver(authAdmin(), email, deviceApprovedEmail({ name, device: deviceName, when: new Date() }), ["changed", "device", email, String(Date.now())], "notice", { fromQueue: true });
}
