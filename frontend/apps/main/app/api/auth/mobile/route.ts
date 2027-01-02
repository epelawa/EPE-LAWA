import { createClient as createStatelessClient, type User } from "@supabase/supabase-js";
import { deleteOwnedAvatar } from "../../../../lib/avatar-ownership";
import { formRateAllowance, formRateMessage } from "../../../../lib/form-server";
import { availabilityFromRpc, isValidHandle, normalizeHandle } from "../../../../lib/member-handle";
import { passwordProblem } from "../../../../lib/password-policy";
import { newPasswordBreachProblem, PASSWORD_CHECK_UNAVAILABLE } from "../../../../lib/password-breach";
import { mapAuthProviderError } from "../../../auth/auth-error";
import { nameProblem } from "../../../../lib/live-validation";
import { createClient, publicConfig } from "../../../../lib/supabase";
import { recordSigninOutcome } from "../../../../../admin/lib/signin-throttle";
import {
  authAdmin, consumeDeviceCode, consumeResetCode, consumeSignupCode, lookupAccount, markConfirmed, revokeSessions,
  sendDeviceApproved, sendDeviceCode, sendPasswordChanged, sendPasswordReset, sendSignupVerification,
} from "../../../../lib/auth-email/service";
import { timedGlobal } from "../../../../lib/timed-fetch";

export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * Mobile registration (master prompt Part 12/15): the Android app reuses the
 * website's exact signup pipeline — the same validation, the same rate limits,
 * the same 6-digit verification email — through one explicit endpoint. No
 * second user database, no parallel auth system, no privileged keys in the
 * app. After the code is accepted here, the app signs in with the password the
 * member chose (device-side Supabase session, SecureStore) and calls the
 * website's `bootstrap_verified_member_profile` RPC for the profile row.
 *
 * The same endpoint carries the rest of the account lifecycle so members never
 * have to leave the app:
 *  - `reset_request` / `reset_complete`: the website's reset email (same token
 *    table, rate limits and lockouts) with a 6-digit code added for the app;
 *  - `change_password`: signed-in change, current password required;
 *  - `delete_account`: Play-policy self-service deletion, password + "DELETE"
 *    required, with the staff guard and anonymisation of required purchase records.
 * Signed-in intents carry the member's own bearer JWT; the admin API is only
 * used server-side, after that JWT and the password were both checked.
 */

const NO_STORE = { "cache-control": "no-store" } as const;
const MAX_BYTES = 4 * 1024;

function reply(status: number, body: Record<string, unknown>) {
  return Response.json(body, { status, headers: NO_STORE });
}

/** Same sanctioned-client gate as the map assistant (see that route's rationale). */
function sanctionedApp(request: Request): boolean {
  return request.headers.get("x-epelawa-app") === "mobile"
    && request.headers.get("cookie") === null
    && request.headers.get("sec-fetch-site") === null;
}

function clean(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/** Mirrors the website's signup field validation (app/auth/actions.ts). */
function signupProblem(input: { email: string; password: string; handle: string; displayName: string }): { field: string; message: string } | null {
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email) ? input.email : "";
  if (!email) return { field: "email", message: "Enter a valid email address." };
  const passwordIssue = passwordProblem(input.password);
  if (passwordIssue) return { field: "password", message: passwordIssue };
  const nameIssue = input.displayName ? nameProblem(input.displayName) : "Enter a display name.";
  if (nameIssue) return { field: "displayName", message: nameIssue };
  if (!isValidHandle(input.handle)) return { field: "handle", message: "Choose a handle with 3–24 letters, numbers or underscores." };
  return null;
}

async function handleAvailability(handle: string): Promise<"available" | "taken" | "unavailable"> {
  const normalized = normalizeHandle(handle);
  if (!isValidHandle(normalized)) return "unavailable";
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("member_handle_availability", { p_handle: normalized });
    if (error) return "unavailable";
    return availabilityFromRpc(data);
  } catch {
    return "unavailable";
  }
}

const INTENTS = new Set(["signup", "verify", "reset_request", "reset_complete", "change_password", "delete_account", "device_code_send", "device_code_verify"]);

function bearer(request: Request): string | null {
  const match = /^Bearer\s+(.+)$/i.exec((request.headers.get("authorization") ?? "").trim());
  const token = match?.[1]?.trim();
  return token && token.length > 20 ? token : null;
}

/** A throwaway anon client: never persists or refreshes a session. */
function statelessClient() {
  const { url, key } = publicConfig();
  return createStatelessClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: timedGlobal() });
}

/** A user-scoped client: auth.uid() must see the member JWT inside the deletion RPC. */
function memberClient(jwt: string) {
  const { url, key } = publicConfig();
  return createStatelessClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: timedGlobal({ Authorization: `Bearer ${jwt}` }),
  });
}

/** The member behind the bearer JWT, or null when it is missing, expired or unconfirmed. */
async function memberFromJwt(request: Request): Promise<User | null> {
  const jwt = bearer(request);
  if (!jwt) return null;
  try {
    const { data, error } = await statelessClient().auth.getUser(jwt);
    return error || !data.user?.email || !data.user.email_confirmed_at ? null : data.user;
  } catch {
    return null;
  }
}

/** Proves the password without touching the member's real sessions (the extra session is revoked by the caller). */
async function passwordMatches(email: string, password: string): Promise<boolean> {
  if (!password || password.length > 256) return false;
  try {
    const client = statelessClient();
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    // The check itself opened a session; end just that one so it never lingers.
    if (data?.session) await client.auth.signOut({ scope: "local" }).catch(() => undefined);
    return !error;
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  if (!sanctionedApp(request)) return reply(403, { error: "Requests must come from the EPE LAWA app." });
  const raw = await request.text().catch(() => "");
  if (!raw || raw.length > MAX_BYTES) return reply(400, { error: "Check your details and try again." });
  let parsed: Record<string, unknown> | null = null;
  try { parsed = JSON.parse(raw) as Record<string, unknown>; } catch { parsed = null; }
  const intent = typeof parsed?.intent === "string" ? parsed.intent : "";
  if (!INTENTS.has(intent)) return reply(400, { error: "Unsupported request." });
  if (intent === "reset_request") return resetRequest(parsed ?? {});
  if (intent === "reset_complete") return resetComplete(parsed ?? {});
  if (intent === "change_password") return changePassword(request, parsed ?? {});
  if (intent === "delete_account") return deleteAccount(request, parsed ?? {});
  if (intent === "device_code_send") return deviceCodeSend(request, parsed ?? {});
  if (intent === "device_code_verify") return deviceCodeVerify(request, parsed ?? {});

  if (!(await formRateAllowance("auth_signup"))) return reply(429, { error: await formRateMessage() });
  let db;
  try { db = authAdmin(); } catch { return reply(503, { error: "Account setup is temporarily unavailable. Please try again later." }); }

  if (intent === "signup") {
    const email = clean(parsed?.email, 200).toLowerCase();
    const password = typeof parsed?.password === "string" ? parsed.password : "";
    const handle = normalizeHandle(clean(parsed?.handle, 40));
    const displayName = clean(parsed?.displayName, 60);
    const problem = signupProblem({ email, password, handle, displayName });
    if (problem) return reply(400, { error: problem.message, field: problem.field });
    const breach = await newPasswordBreachProblem(password);
    if (breach) return reply(breach === PASSWORD_CHECK_UNAVAILABLE ? 503 : 400, { error: breach, field: "password" });
    const availability = await handleAvailability(handle);
    if (availability === "taken") return reply(400, { error: "That handle is already in use. Choose another handle.", field: "handle" });
    if (availability !== "available") return reply(503, { error: "Handle availability could not be checked because account setup is temporarily unavailable. Please try again later." });

    try {
      const existing = await lookupAccount(db, email);
      if (existing?.confirmed) {
        // Same honesty as the website: no account is created; the email explains.
        return reply(200, { status: "existing", message: "You already have an EPE LAWA account with this email. Sign in instead — we have emailed you the details." });
      }
      let userId = existing?.id ?? null;
      if (!userId) {
        // No password on the account until the email is proven (see the website's signUp).
        const { data: created, error } = await db.auth.admin.createUser({ email, email_confirm: false, user_metadata: { handle, display_name: displayName } });
        if (error || !created.user) return reply(400, { error: "Check your details and try again." });
        userId = created.user.id;
      }
      // A retry never changes the unconfirmed account: its credentials ride on its own new code.
      const outcome = await sendSignupVerification(db, { id: userId, email, name: displayName }, {}, { password, handle, displayName });
      if (outcome.status === "limited") return reply(429, { error: "Too many codes were requested for this address. Please wait an hour and try again." });
      if (outcome.status === "failed") return reply(503, { error: "We couldn't send the verification email right now. Please try again in a minute." });
      if (outcome.status === "cooldown") {
        // Nothing from this attempt was saved; the earlier code keeps the earlier details.
        return reply(200, { status: "notice", message: `We emailed ${email} a moment ago. That code keeps the password you chose then. To use the details you just entered, wait ${outcome.retryAfter ?? 60} seconds and try again.` });
      }
      return reply(200, { status: "notice", message: `We emailed a 6-digit code to ${email}. Enter it to finish creating your account.` });
    } catch {
      return reply(503, { error: "Account setup is temporarily unavailable. Please try again later." });
    }
  }

  // intent === "verify": the code service itself locks repeated wrong tries.
  const email = clean(parsed?.email, 200).toLowerCase();
  const token = clean(parsed?.token, 12).replace(/\s/g, "");
  if (!email || !/^\d{6}$/.test(token)) return reply(400, { error: "Enter the 6-digit code from your email." });
  try {
    const result = await consumeSignupCode(db, email, token);
    if (result.status === "expired") return reply(400, { error: "This code has expired. Ask for a new code and try again." });
    if (result.status === "locked") return reply(429, { error: "Too many wrong tries for this code. Ask for a new code and try again." });
    if (result.status === "unavailable") return reply(503, { error: "Verification is temporarily unavailable. Please try again in a minute." });
    if (result.status === "invalid") {
      const left = typeof result.remaining === "number" && result.remaining > 0 ? ` ${result.remaining} ${result.remaining === 1 ? "try" : "tries"} left.` : "";
      return reply(400, { error: `That code isn't right. Check the latest email and try again.${left}` });
    }
    if (result.status !== "ok") return reply(503, { error: "Verification is temporarily unavailable. Please try again in a minute." });
    if (!(await markConfirmed(db, result.userId, result.attempt))) return reply(503, { error: "Your code was accepted, but we couldn't activate the account. Please try again shortly." });
    return reply(200, { status: "verified", message: "Your account is verified. Sign in to continue." });
  } catch {
    return reply(503, { error: "We couldn't complete that request. Check your details and try again." });
  }
}

/** Same answer whether or not the address has an account; the email carries a code and a link. */
async function resetRequest(parsed: Record<string, unknown>) {
  const email = clean(parsed.email, 200).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply(400, { error: "Enter a valid email address.", field: "email" });
  if (!(await formRateAllowance("auth_reset"))) return reply(429, { error: await formRateMessage() });
  const notice = { status: "notice", message: `If an account uses ${email}, we've emailed it a 6-digit reset code. It expires in 10 minutes — check your spam folder too.` };
  try {
    const db = authAdmin();
    const account = await lookupAccount(db, email);
    // Cooldown and hourly-limit outcomes only exist for real accounts, so they get
    // the same reply as everything else (no account enumeration); the earlier
    // code stays valid and the app's resend timer matches the 60 s cooldown.
    if (account) await sendPasswordReset(db, { id: account.id, email, name: account.displayName }, false, { withCode: true });
    return reply(200, notice);
  } catch {
    return reply(503, { error: "Password reset is temporarily unavailable. Please try again in a minute." });
  }
}

async function resetComplete(parsed: Record<string, unknown>) {
  const email = clean(parsed.email, 200).toLowerCase();
  const token = clean(parsed.token, 12).replace(/\s/g, "");
  const password = typeof parsed.password === "string" ? parsed.password : "";
  if (!email || !/^\d{6}$/.test(token)) return reply(400, { error: "Enter the 6-digit code from your email.", field: "code" });
  // Check the new password before spending the code, so a weak choice never burns it.
  const weak = passwordProblem(password, { email });
  if (weak) return reply(400, { error: weak, field: "password" });
  if (!(await formRateAllowance("auth_otp", 10))) return reply(429, { error: await formRateMessage() });
  try {
    const db = authAdmin();
    const breach = await newPasswordBreachProblem(password);
    if (breach) return reply(breach === PASSWORD_CHECK_UNAVAILABLE ? 503 : 400, { error: breach, field: "password" });
    const result = await consumeResetCode(db, email, token);
    if (result.status === "expired") return reply(400, { error: "This code has expired. Ask for a new code and try again.", field: "code" });
    if (result.status === "locked") return reply(429, { error: "Too many wrong tries for this code. Ask for a new code and try again.", field: "code" });
    if (result.status === "invalid") {
      const left = typeof result.remaining === "number" && result.remaining > 0 ? ` ${result.remaining} ${result.remaining === 1 ? "try" : "tries"} left.` : "";
      return reply(400, { error: `That code isn't right. Check the latest email and try again.${left}`, field: "code" });
    }
    if (result.status !== "ok") return reply(503, { error: "Password reset is temporarily unavailable. Please try again in a minute." });
    const { error } = await db.auth.admin.updateUserById(result.userId, { password, email_confirm: true });
    if (error) return reply(503, { error: mapAuthProviderError(error, "recovery") });
    // Same as the website's reset: every old session ends, the lock lifts, the owner is told.
    await revokeSessions(db, result.userId).catch(() => undefined);
    await recordSigninOutcome(email, "verified");
    const account = await lookupAccount(db, email).catch(() => null);
    await sendPasswordChanged(email, account?.displayName ?? null).catch(() => undefined);
    return reply(200, { status: "reset", message: "Your password has been changed. Signing you in…" });
  } catch {
    return reply(503, { error: "Password reset is temporarily unavailable. Please try again in a minute." });
  }
}

async function changePassword(request: Request, parsed: Record<string, unknown>) {
  const user = await memberFromJwt(request);
  if (!user?.email) return reply(401, { error: "Your session has ended. Sign in again to change your password." });
  const current = typeof parsed.currentPassword === "string" ? parsed.currentPassword : "";
  const next = typeof parsed.newPassword === "string" ? parsed.newPassword : "";
  if (!current) return reply(400, { error: "Enter your current password to confirm this change.", field: "currentPassword" });
  if (next === current) return reply(400, { error: "Choose a password different from your current one.", field: "newPassword" });
  const weak = passwordProblem(next, { email: user.email });
  if (weak) return reply(400, { error: weak, field: "newPassword" });
  if (!(await formRateAllowance("auth_password_change", 5))) return reply(429, { error: await formRateMessage() });
  if (!(await passwordMatches(user.email, current))) return reply(400, { error: "That current password is not correct. No change was made.", field: "currentPassword" });
  try {
    const db = authAdmin();
    const breach = await newPasswordBreachProblem(next);
    if (breach) return reply(breach === PASSWORD_CHECK_UNAVAILABLE ? 503 : 400, { error: breach, field: "newPassword" });
    const { error } = await db.auth.admin.updateUserById(user.id, { password: next });
    if (error) return reply(503, { error: mapAuthProviderError(error, "recovery") });
    // Old sessions everywhere (and the check session above) end; the app signs straight back in.
    await revokeSessions(db, user.id).catch(() => undefined);
    await recordSigninOutcome(user.email, "verified");
    const name = typeof user.user_metadata?.display_name === "string" ? user.user_metadata.display_name : null;
    await sendPasswordChanged(user.email, name).catch(() => undefined);
    return reply(200, { status: "changed", message: "Your password has been changed. Other devices were signed out." });
  } catch {
    return reply(503, { error: "We couldn't complete the password change. Please try again later." });
  }
}

/** Accounts created with Google (or any provider) have no password unless the member later set one. */
function hasPassword(user: User): boolean {
  const providers = Array.isArray(user.app_metadata?.providers) ? (user.app_metadata.providers as unknown[]) : [user.app_metadata?.provider];
  return providers.includes("email");
}

/** Without a password, a fresh sign-in is the proof of identity for deletion. */
const REAUTH_WINDOW_MS = 15 * 60_000;

async function deleteAccount(request: Request, parsed: Record<string, unknown>) {
  const user = await memberFromJwt(request);
  if (!user?.email) return reply(401, { error: "Your session has ended. Sign in again to delete your account." });
  if (clean(parsed.confirm, 20) !== "DELETE") return reply(400, { error: "Type DELETE to confirm.", field: "confirm" });
  if (!(await formRateAllowance("auth_password_change", 5))) return reply(429, { error: await formRateMessage() });
  if (hasPassword(user)) {
    const password = typeof parsed.password === "string" ? parsed.password : "";
    if (!password) return reply(400, { error: "Enter your password to confirm.", field: "password" });
    if (!(await passwordMatches(user.email, password))) return reply(400, { error: "That password is not correct. Nothing was deleted.", field: "password" });
  } else {
    // Google sign-in members (Play requires in-app deletion for every account type).
    const lastSignIn = user.last_sign_in_at ? Date.parse(user.last_sign_in_at) : NaN;
    if (!Number.isFinite(lastSignIn) || Date.now() - lastSignIn > REAUTH_WINDOW_MS) {
      return reply(401, { error: "For your safety, sign out and sign in with Google again, then delete your account within 15 minutes.", field: "reauth" });
    }
  }
  const jwt = bearer(request);
  if (!jwt) return reply(401, { error: "Your session has ended. Sign in again to delete your account." });
  let db;
  try { db = authAdmin(); } catch { return reply(503, { error: "Account deletion is temporarily unavailable. Please try again later." }); }
  try {
    // Staff are removed by an administrator. Members use the user-scoped RPC so auth.uid()
    // remains the caller; the admin client must never impersonate them for this operation.
    const staff = await db.from("staff_profiles").select("user_id").eq("user_id", user.id).maybeSingle();
    if (staff.error) return reply(503, { error: "Account deletion is temporarily unavailable. Please try again later." });
    if (staff.data) return reply(409, { error: "Staff accounts can only be removed by an EPE LAWA administrator." });
    const profile = await db.from("profiles").select("avatar_key").eq("user_id", user.id).maybeSingle();
    const avatarKey = typeof profile.data?.avatar_key === "string" ? profile.data.avatar_key : null;
    let ownsAvatar = false;
    if (avatarKey) {
      const ownership = await db.from("member_avatar_objects").select("user_id").eq("key", avatarKey).maybeSingle();
      ownsAvatar = !ownership.error && ownership.data?.user_id === user.id;
    }
    const { error } = await memberClient(jwt).rpc("member_delete_self", { p_confirm: "DELETE" });
    if (error) {
      console.error("mobile self-delete failed", { code: error.code ?? "unknown" });
      return reply(503, { error: "Account deletion is temporarily unavailable. Please try again later." });
    }
    // Ownership was verified before the RPC because its cascade may remove the record.
    if (avatarKey && ownsAvatar) await deleteOwnedAvatar(user.id, avatarKey, true);
    return reply(200, { status: "deleted", message: "Your EPE LAWA account has been deleted. Required purchase records are anonymised." });
  } catch {
    return reply(503, { error: "Account deletion is temporarily unavailable. Please try again later." });
  }
}

/** Device ids are the app's own random 31-bit numbers (see the e2ee device store). */
function deviceIdFrom(value: unknown): number | null {
  const id = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isInteger(id) && id > 0 && id < 2 ** 31 ? id : null;
}

function memberDisplayName(user: User): string | null {
  return typeof user.user_metadata?.display_name === "string" ? user.user_metadata.display_name : typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name : null;
}

/**
 * New phone, encrypted chats: email a 6-digit code to the account so the member
 * can approve this phone without another phone. Only for a phone of this account
 * that is still waiting; the code works for that phone only (see sendDeviceCode).
 */
async function deviceCodeSend(request: Request, parsed: Record<string, unknown>) {
  const user = await memberFromJwt(request);
  if (!user?.email) return reply(401, { error: "Your session has ended. Sign in again, then ask for a new code." });
  const deviceId = deviceIdFrom(parsed.deviceId);
  if (!deviceId) return reply(400, { error: "Open chats on this phone first, then ask for a code." });
  if (!(await formRateAllowance("auth_otp", 6))) return reply(429, { error: await formRateMessage() });
  let db;
  try { db = authAdmin(); } catch { return reply(503, { error: "Codes can't be sent right now. Please try again later." }); }
  const { data, error } = await db.rpc("e2ee_device_pending", { p_user_id: user.id, p_device_id: deviceId });
  if (error) return reply(503, { error: "Codes can't be sent right now. Please try again later." });
  const state = (data ?? {}) as { pending?: boolean; missing?: boolean; name?: string | null };
  if (state.missing) return reply(404, { error: "Open chats on this phone first, then ask for a code." });
  if (!state.pending) return reply(200, { status: "approved", message: "This phone is already approved." });
  const outcome = await sendDeviceCode(db, { id: user.id, email: user.email, name: memberDisplayName(user) }, deviceId, state.name ?? "A new phone");
  if (outcome.status === "sent") return reply(200, { status: "sent", message: "We sent a 6-digit code to your email. It works for 10 minutes." });
  if (outcome.status === "cooldown") return reply(429, { error: `Wait ${outcome.retryAfter ?? 60} seconds before asking for another code.`, retryAfter: outcome.retryAfter ?? 60 });
  if (outcome.status === "limited") return reply(429, { error: "Too many codes were asked for. Try again in an hour." });
  return reply(503, { error: "The code email couldn't be sent. Please try again in a minute." });
}

async function deviceCodeVerify(request: Request, parsed: Record<string, unknown>) {
  const user = await memberFromJwt(request);
  if (!user?.email) return reply(401, { error: "Your session has ended. Sign in again, then ask for a new code." });
  const deviceId = deviceIdFrom(parsed.deviceId);
  const code = clean(parsed.code, 12).replace(/\s/g, "");
  if (!deviceId) return reply(400, { error: "Open chats on this phone first, then ask for a code." });
  if (!/^\d{6}$/.test(code)) return reply(400, { error: "Enter the 6-digit code from the email.", field: "code" });
  let db;
  try { db = authAdmin(); } catch { return reply(503, { error: "Codes can't be checked right now. Please try again later." }); }
  const outcome = await consumeDeviceCode(db, user.email, deviceId, code);
  if (outcome.status === "expired") return reply(400, { error: "That code has expired. Ask for a new one.", field: "code" });
  if (outcome.status === "locked") return reply(400, { error: "Too many wrong tries. Ask for a new code.", field: "code" });
  if (outcome.status === "unavailable") return reply(503, { error: "Codes can't be checked right now. Please try again later." });
  if (outcome.status !== "ok" || outcome.userId !== user.id) {
    const left = outcome.status === "invalid" && typeof outcome.remaining === "number" ? ` ${outcome.remaining} ${outcome.remaining === 1 ? "try" : "tries"} left.` : "";
    return reply(400, { error: `That code isn't right.${left}`, field: "code" });
  }
  const approved = await db.rpc("e2ee_device_approve_verified", { p_user_id: user.id, p_device_id: deviceId });
  const result = (approved.data ?? {}) as { status?: string; already?: boolean; name?: string | null };
  if (approved.error || result.status !== "ok") return reply(503, { error: "This phone couldn't be approved just now. Ask for a new code and try again." });
  if (!result.already) {
    const device = result.name ?? "A new phone";
    const title = "New phone approved";
    const body = `${device} can now read your encrypted chats. Not you? Remove it in Chat devices.`;
    // Every phone of the account hears about it (the inbox row and a push), plus a security email.
    await db.from("notifications").insert({ user_id: user.id, kind: "chat_moderation", title, body, url: "/chat-devices" }).then(() => undefined, () => undefined);
    await db.from("member_push_queue").insert({ user_id: user.id, kind: "chat_moderation", title, body, url: "/chat-devices" }).then(() => undefined, () => undefined);
    await sendDeviceApproved(user.email, memberDisplayName(user), device).catch(() => undefined);
  }
  return reply(200, { status: "approved", message: "This phone is approved. Your encrypted chats will open here now." });
}
