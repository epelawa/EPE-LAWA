"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "../../lib/supabase";
import { siteUrl } from "../../lib/site";
import { ACTIVITY_COOKIE, ACTIVITY_COOKIE_MAX_AGE_SECONDS } from "../../lib/session-policy";
import { mapAuthProviderError } from "./auth-error";
import { formRateAllowance, formRateMessage, formRateUnavailableMessage } from "../../lib/form-server";
import { admitSigninAttempt, normaliseSigninEmail, recordSigninOutcome, signinBusyMessage, signinLockExitAllowed, signinLockedMessage, type SigninOutcome } from "../../../admin/lib/signin-throttle";
import { availabilityFromRpc, isValidHandle, normalizeHandle } from "../../lib/member-handle";
import { handleResendSignupVerification, handleVerifyEmailOtp, OTP_TTL_SECONDS, RESEND_SECONDS, type AuthState, type ResendResult } from "../../lib/auth-otp";
import { passwordProblem } from "../../lib/password-policy";
import { newPasswordBreachProblem } from "../../lib/password-breach";
import { nameProblem } from "../../lib/live-validation";
import { createVerifiedProfileDirect } from "../../lib/member-profile-repair";
import {
  authAdmin, consumeLink, consumeSignupCode, lookupAccount, markConfirmed, peekLink, revokeSessions,
  sendExistingAccountNotice, sendPasswordChanged, sendPasswordReset, sendSignupVerification, sendWelcome, startSession,
} from "../../lib/auth-email/service";
import { safeAuthNext } from "../../lib/safe-auth-next";
import { waitAtMost } from "../../lib/bounded-wait";
import { unlinkPushDevice } from "../../lib/push-signout";
export type { AuthState } from "../../lib/auth-otp";
const genericError = "We couldn’t complete that request. Check your details and try again.";
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
function field(data: FormData, key: string): string {
  const value = data.get(key);
  return typeof value === "string" ? value.trim() : "";
}
function passwordField(data: FormData): string {
  const value = data.get("password");
  return typeof value === "string" ? value : "";
}
function validEmail(email: string) { return email.length <= 254 && emailPattern.test(email); }
type SignupField = "displayName" | "handle" | "email" | "password";
function signupValidationError(input: { email: string; password: string; handle: string; displayName: string }): { field: SignupField; message: string } | null {
  if (!input.displayName) return { field: "displayName", message: "Enter your name to create an account." };
  if (input.displayName.length > 60) return { field: "displayName", message: "Your name must be 60 characters or fewer." };
  const nameIssue = nameProblem(input.displayName);
  if (nameIssue) return { field: "displayName", message: nameIssue };
  if (!isValidHandle(input.handle)) return { field: "handle", message: "Choose a handle with 3–24 letters, numbers or underscores." };
  if (!validEmail(input.email)) return { field: "email", message: "Enter a valid email address." };
  const weak = passwordProblem(input.password, { email: input.email, handle: input.handle });
  if (weak) return { field: "password", message: weak };
  return null;
}
function authCallbackUrl(nextPath: string): string {
  const url = new URL("/auth/callback", siteUrl);
  url.searchParams.set("next", nextPath);
  return url.toString();
}
function memberDashboardUrl(nextPath: string): string {
  if (nextPath === "/dashboard") return "/dashboard";
  const params = new URLSearchParams({ after: nextPath });
  return `/dashboard?${params.toString()}`;
}
export async function checkHandleAvailability(rawHandle: string): Promise<"available" | "taken" | "unavailable"> {
  const handle = normalizeHandle(typeof rawHandle === "string" ? rawHandle : "");
  if (!isValidHandle(handle)) return "unavailable";
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("member_handle_availability", { p_handle: handle });
    if (error) return "unavailable";
    return availabilityFromRpc(data);
  } catch { return "unavailable"; }
}
export async function verifyHandleBeforeContinue(rawHandle: string): Promise<"available" | "taken" | "unavailable"> {
  return checkHandleAvailability(rawHandle);
}
export async function signUp(_state: AuthState, data: FormData): Promise<AuthState> {
  const email = field(data, "email").toLowerCase();
  const password = passwordField(data);
  const handle = normalizeHandle(field(data, "handle"));
  const displayName = field(data, "displayName");
  const values = { email, handle, displayName };
  // Every refusal returns what was typed, so the form never loses the name,
  // handle or email between attempts, and names the field to fix.
  const fail = (message: string, fieldName?: SignupField): AuthState => ({ status: "error", message, values, fieldErrors: fieldName ? { [fieldName]: message } : undefined });
  const invalid = signupValidationError({ email, password, handle, displayName });
  if (invalid) return fail(invalid.message, invalid.field);
  if (!(await formRateAllowance("auth_signup"))) return fail(await formRateMessage());
  const breach = await newPasswordBreachProblem(password);
  if (breach) return fail(breach, "password");
  const availability = await checkHandleAvailability(handle);
  if (availability === "taken") return fail("That handle is already in use. Choose another handle.", "handle");
  if (availability !== "available") return fail("Handle availability could not be checked because account setup is temporarily unavailable. Please try again later.");
  let db;
  try { db = authAdmin(); } catch { return fail("Account setup is temporarily unavailable. Please try again later."); }
  try {
    const existing = await lookupAccount(db, email);
    let outcome;
    if (existing?.confirmed) {
      // Same screen as a new sign-up; the inbox gets "you already have an account".
      outcome = await sendExistingAccountNotice(db, { id: existing.id, email, name: existing.displayName ?? displayName });
    } else {
      let userId = existing?.id ?? null;
      if (!userId) {
        // Created unconfirmed and without a password through the admin API (Supabase sends
        // nothing): this attempt's password is bound to its own code below and set only
        // when that code or link is used, i.e. after the email is proven.
        const { data: created, error } = await db.auth.admin.createUser({ email, email_confirm: false, user_metadata: { handle, display_name: displayName } });
        if (error || !created.user) return fail(mapAuthProviderError(error, "signup"));
        userId = created.user.id;
      }
      // An unconfirmed account is never changed here: a retry only issues a new challenge
      // carrying its own credentials (older ones are revoked and apply nothing new).
      outcome = await sendSignupVerification(db, { id: userId, email, name: displayName }, {}, { password, handle, displayName });
    }
    if (outcome.status === "limited") return fail("Too many codes were requested for this address. Please wait an hour and try again.");
    if (outcome.status === "failed") return fail("We couldn’t send the verification email right now. Please try again in a minute.");
    return {
      status: "notice",
      message: outcome.status === "cooldown"
        // Nothing from this attempt was saved: the earlier code keeps the earlier details.
        ? `We emailed ${email} a moment ago. That code keeps the password you chose then. To use the details you just entered, wait ${outcome.retryAfter ?? RESEND_SECONDS} seconds and create the account again.`
        : `We emailed a 6-digit code to ${email}. If you already have an account, the email explains how to sign in instead.`,
      values,
      resendIn: outcome.retryAfter ?? RESEND_SECONDS,
      expiresIn: OTP_TTL_SECONDS,
    };
  } catch (error) { return fail(mapAuthProviderError(error, "signup")); }
}
/** Suggest a free handle from a name or email (Google sign-ups arrive without one). */
export async function suggestMemberHandle(seed: string): Promise<string> {
  const base = (seed.split("@")[0] ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 18) || "member";
  const stem = base.length >= 3 ? base : `${base}_epe`.slice(0, 18);
  const candidates = [stem, ...Array.from({ length: 6 }, () => `${stem}${Math.floor(10 + Math.random() * 9990)}`)];
  for (const candidate of candidates) {
    if ((await checkHandleAvailability(candidate)) === "available") return candidate;
  }
  return "";
}
export async function completeVerifiedMemberHandle(_state: AuthState, data: FormData): Promise<AuthState> {
  const handle = normalizeHandle(field(data, "handle"));
  const displayName = field(data, "displayName");
  const nextPath = safeAuthNext(field(data, "next") || null);
  const values = { handle, displayName };
  if (!displayName || displayName.length > 60) return { status: "error", message: "Enter a display name of 1–60 characters.", values };
  const nameIssue = nameProblem(displayName);
  if (nameIssue) return { status: "error", message: nameIssue, values, fieldErrors: { displayName: nameIssue } };
  if (!isValidHandle(handle)) return { status: "error", message: "Choose a handle with 3–24 letters, numbers or underscores.", values };
  try {
    const supabase = await createClient();
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user || !user.email_confirmed_at) return { status: "error", message: "Your verified sign-in is required. Please sign in again.", values };
    const { data: existing, error: profileError } = await supabase.from("profiles").select("user_id, handle, display_name, deleted_at").eq("user_id", user.id).maybeSingle();
    if (profileError) return { status: "error", message: "We couldn’t confirm your profile state. No account changes were made; please try again later.", values };
    if (existing) {
      if (existing.deleted_at) return { status: "error", message: "This profile is unavailable and cannot be reactivated here.", values };
      return { status: "error", message: "A member profile already exists. Refresh the page to continue.", values };
    }
    const availability = await checkHandleAvailability(handle);
    if (availability === "taken") return { status: "error", message: "That handle is already in use. Choose another handle.", values };
    if (availability !== "available") return { status: "error", message: "Handle availability could not be confirmed. No account changes were made; please try again later.", values };
    // Save only the public name and handle selected for this member profile.
    const { error: updateError } = await supabase.auth.updateUser({ data: { handle, display_name: displayName } });
    if (updateError) return { status: "error", message: "Your profile details could not be saved. Please try again later.", values };
    const { data: created, error: bootstrapError } = await supabase.rpc("bootstrap_verified_member_profile");
    if (bootstrapError || created !== true) {
      console.error("member bootstrap did not create a profile", { code: bootstrapError?.code ?? null, created });
      // Fallback (Google sign-ups got stuck here): the user is verified server-side
      // above and the handle was just checked, so create the row with the service role.
      const outcome = await createVerifiedProfileDirect(user.id, handle, displayName);
      if (outcome === "taken") return { status: "error", message: "That handle was just taken. Choose another one.", values, fieldErrors: { handle: "That handle was just taken. Choose another one." } };
      if (outcome !== "ok") return { status: "error", message: "Your profile details were saved, but profile setup could not be confirmed. Try again in a minute or contact support.", values };
    }
    redirect(nextPath);
  } catch (error) {
    if (error && typeof error === "object" && "digest" in error) throw error;
    return { status: "error", message: "We couldn’t complete profile setup. Please try again.", values };
  }
}

export async function signInWithGoogle(data: FormData): Promise<void> {
  const nextPath = safeAuthNext(field(data, "next") || null);
  const dashboardDestination = memberDashboardUrl(nextPath);
  try {
    const supabase = await createClient();
    const { data: oauth, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: authCallbackUrl(dashboardDestination),
        queryParams: { prompt: "select_account" },
      },
    });
    if (error || !oauth.url) redirect("/login?google_error=1");
    redirect(oauth.url);
  } catch (error) {
    if (error && typeof error === "object" && "digest" in error) throw error;
    redirect("/login?google_error=1");
  }
}

export async function signIn(_state: AuthState, data: FormData): Promise<AuthState> {
  // One normalised spelling for the lock key AND the provider (Strix review on PR #280).
  const email = normaliseSigninEmail(field(data, "email"));
  const password = passwordField(data);
  const nextPath = safeAuthNext(field(data, "next") || null);
  if (!validEmail(email)) return { status: "error", message: "Enter a valid email address.", fieldErrors: { email: "Enter a valid email address." } };
  if (!password) return { status: "error", message: "Enter your password.", fieldErrors: { password: "Enter your password." } };
  if (password.length > 128) return { status: "error", message: "Your password must be no more than 128 characters.", fieldErrors: { password: "Your password must be no more than 128 characters." } };
  // Network budget first, as every signed-out form does: a refused caller writes
  // nothing to the per-account table (Strix review on PR #280).
  if (!(await formRateAllowance("auth_signin", 15))) return { status: "error", message: await formRateMessage() };
  // One solved, single-use challenge per password check, so arming a lock
  // costs more than a plain request (Strix review on PR #280).
  // Reserve one of this email's password checks (atomic, so parallel requests
  // cannot all slip past the lock). Every path below closes the attempt.
  const gate = await admitSigninAttempt(email);
  if (!gate.allowed) {
    if (gate.reason === "locked") return { status: "error", message: signinLockedMessage(gate.retryAfterSeconds), values: { email } };
    if (gate.reason === "busy") return { status: "error", message: signinBusyMessage(gate.retryAfterSeconds), values: { email } };
    return { status: "error", message: formRateUnavailableMessage, values: { email } };
  }
  let closed = false;
  const close = async (outcome: SigninOutcome) => { closed = true; return recordSigninOutcome(email, outcome, gate.reservation); };
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      if (error.code === "invalid_credentials") {
        const lockedFor = await close("rejected");
        if (lockedFor > 0) return { status: "error", message: signinLockedMessage(lockedFor), values: { email } };
        return { status: "error", message: mapAuthProviderError(error, "signin") };
      }
      if (error.code === "email_not_confirmed") {
        // The password was right; only the address is unconfirmed.
        await close("verified");
        const sent = await resendFor(email).catch((): ResendResult => ({ status: "failed" }));
        return {
          status: "notice",
          message: sent.status === "failed"
            ? "Your email isn’t confirmed yet. Tap “Resend code” to get a 6-digit code."
            : `Your email isn’t confirmed yet. We emailed a 6-digit code to ${email}.`,
          values: { email },
          resendIn: sent.status === "failed" ? 0 : sent.retryAfter ?? RESEND_SECONDS,
          expiresIn: OTP_TTL_SECONDS,
        };
      }
      // Provider outage or rate limit: no password was judged.
      await close("unknown");
      return { status: "error", message: mapAuthProviderError(error, "signin") };
    }
    await close("verified");
    // Keep incomplete accounts in the dashboard's profile-completion flow, even
    // when sign-in began from a protected page.
    const userId = data.user?.id;
    if (userId) {
      // Safety net: make sure the profile exists before it is checked (never blocks sign-in).
      await waitAtMost(() => supabase.rpc("ensure_my_profile"));
      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("user_id, deleted_at")
        .eq("user_id", userId)
        .maybeSingle();
      if (profileError || !profile || profile.deleted_at) {
        redirect(memberDashboardUrl(nextPath));
      }
      try {
        const cookieStore = await cookies();
        cookieStore.set(ACTIVITY_COOKIE.member, String(Date.now()), {
          path: "/",
          maxAge: ACTIVITY_COOKIE_MAX_AGE_SECONDS,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          httpOnly: false,
        });
      } catch {
        // The client guard records activity on the dashboard even if this write is refused.
      }
      redirect(nextPath);
    }
    redirect(nextPath);
  } catch (error) {
    if (error && typeof error === "object" && "digest" in error) throw error;
    if (!closed) await close("unknown");
    return { status: "error", message: mapAuthProviderError(error, "signin") };
  }
}
export async function requestPasswordReset(_state: AuthState, data: FormData): Promise<AuthState> {
  const email = normaliseSigninEmail(field(data, "email"));
  if (!validEmail(email)) return { status: "error", message: "Enter a valid email address." };
  // A locked address keeps a small reserved lane, so filling the shared reset
  // budget cannot close the way out of a lock (Strix review on PR #280).
  if (!(await formRateAllowance("auth_reset")) && !(await signinLockExitAllowed(email, "reset"))) return { status: "error", message: await formRateMessage() };
  const notice: AuthState = { status: "notice", message: `If an account uses ${email}, we’ve emailed it a reset link. The link works once and expires in 30 minutes — check your spam folder too.`, values: { email } };
  try {
    const db = authAdmin();
    const account = await lookupAccount(db, email);
    // Same answer whether or not the address has an account.
    if (account) await sendPasswordReset(db, { id: account.id, email, name: account.displayName });
    return notice;
  } catch { return { status: "error", message: genericError }; }
}
/** Resend for an address waiting for confirmation; anything else is silently skipped. */
async function resendFor(email: string): Promise<ResendResult> {
  const db = authAdmin();
  const account = await lookupAccount(db, email);
  if (!account || account.confirmed) return { status: "skipped" };
  return sendSignupVerification(db, { id: account.id, email, name: account.displayName });
}
export async function resendSignupVerification(_state: AuthState, data: FormData): Promise<AuthState> {
  if (!(await formRateAllowance("auth_resend"))) return { status: "error", message: await formRateMessage() };
  return handleResendSignupVerification(data, { resend: resendFor });
}
export async function updatePassword(_state: AuthState, data: FormData): Promise<AuthState> {
  const password = passwordField(data);
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { status: "error", message: "Your session has ended. Sign in again, or request a password reset." };
    const weak = passwordProblem(password, { email: user.email ?? "" });
    if (weak) return { status: "error", message: weak };
    if (!(await formRateAllowance("auth_password_change"))) return { status: "error", message: await formRateMessage() };
    const breach = await newPasswordBreachProblem(password);
    if (breach) return { status: "error", message: breach, fieldErrors: { password: breach } };
    const { error } = await supabase.auth.updateUser({ password });
    if (error) return { status: "error", message: mapAuthProviderError(error, "recovery") };
    // Sign out every other device that had the old password; this one stays signed in.
    await supabase.auth.signOut({ scope: "others" }).catch(() => undefined);
    if (user.email) {
      // A completed change lifts any sign-in lock and tells the owner.
      await recordSigninOutcome(user.email, "verified");
      await sendPasswordChanged(user.email, typeof user.user_metadata?.display_name === "string" ? user.user_metadata.display_name : null).catch(() => undefined);
    }
    redirect("/dashboard");
  } catch (error) {
    if (error && typeof error === "object" && "digest" in error) throw error;
    return { status: "error", message: genericError };
  }
}
export async function verifyEmailOtp(_state: AuthState, data: FormData): Promise<AuthState> {
  // The code form's "send a new code" button posts here; it sends email, so it is
  // charged to the resend budget like the standalone resend, never to the code
  // budget or the locked-address code lane (CodeRabbit review on PR #282).
  if (field(data, "intent") === "resend") return resendSignupVerification(_state, data);
  // Same reserved lane as reset for a locked address (Strix review on PR #280).
  if (!(await formRateAllowance("auth_otp", 10)) && !(await signinLockExitAllowed(normaliseSigninEmail(field(data, "email")), "code"))) return { status: "error", message: await formRateMessage() };
  let db;
  try { db = authAdmin(); } catch { return { status: "error", message: "Verification is temporarily unavailable. Please try again in a minute." }; }
  const outcome = await handleVerifyEmailOtp(data, {
    consume: (email, code) => consumeSignupCode(db, email, code),
    confirm: (userId, attempt) => markConfirmed(db, userId, attempt),
    startSession: async (email) => { const ok = await startSession(db, email); if (ok) await stampMemberActivity(); return ok; },
    afterConfirm: async (email) => {
      const account = await lookupAccount(db, email).catch(() => null);
      await sendWelcome(email, account?.displayName ?? null);
    },
    resend: resendFor,
  });
  if ("redirectTo" in outcome) {
    // A valid emailed code proves control of the address: lift any sign-in lock on it.
    await recordSigninOutcome(normaliseSigninEmail(field(data, "email")), "verified");
    redirect(outcome.redirectTo);
  }
  return outcome;
}
/** A fresh sign-in starts a fresh member inactivity window (a stale stamp would bounce /dashboard to sign-out). */
async function stampMemberActivity(): Promise<void> {
  try {
    (await cookies()).set(ACTIVITY_COOKIE.member, String(Date.now()), {
      path: "/", maxAge: ACTIVITY_COOKIE_MAX_AGE_SECONDS, sameSite: "lax", secure: process.env.NODE_ENV === "production", httpOnly: false,
    });
  } catch { /* The client guard records activity on the dashboard even if this write is refused. */ }
}
/** The one-tap link from the verification email. Runs on a button press, never on page load, so mail scanners consume nothing. */
export async function confirmEmailLink(_state: AuthState, data: FormData): Promise<AuthState> {
  const token = field(data, "token");
  if (!(await formRateAllowance("auth_otp", 10))) return { status: "error", message: await formRateMessage() };
  let done: string | null = null;
  try {
    const db = authAdmin();
    const used = await consumeLink(db, "signup", token);
    if (used.status !== "ok") return { status: "error", message: used.status === "unavailable" ? "Confirmation is temporarily unavailable. Please try again in a minute." : "This link has expired or was already used. Sign in, or request a new code below." };
    if (!(await markConfirmed(db, used.userId, used.attempt))) return { status: "error", message: "We couldn’t activate your account just now. Please try the link again shortly." };
    await recordSigninOutcome(used.email, "verified");
    const account = await lookupAccount(db, used.email).catch(() => null);
    await sendWelcome(used.email, account?.displayName ?? null);
    const signedIn = await startSession(db, used.email);
    if (signedIn) await stampMemberActivity();
    done = signedIn ? "/auth/done?kind=confirmed-signed-in" : "/auth/done?kind=confirmed";
  } catch { return { status: "error", message: genericError }; }
  redirect(done);
}
/** Our own reset (and staff invitation) link: checks the token, the new password, then rotates every session. */
export async function completePasswordReset(_state: AuthState, data: FormData): Promise<AuthState> {
  const token = field(data, "token");
  const invite = field(data, "invite") === "1";
  const password = passwordField(data);
  const confirm = typeof data.get("confirm") === "string" ? String(data.get("confirm")) : "";
  if (password !== confirm) return { status: "error", message: "The two passwords don’t match.", fieldErrors: { password: "The two passwords don’t match." } };
  const firstCheck = passwordProblem(password);
  if (firstCheck) return { status: "error", message: firstCheck, fieldErrors: { password: firstCheck } };
  if (!(await formRateAllowance("auth_otp", 10))) return { status: "error", message: await formRateMessage() };
  const purpose = invite ? "invite" : "reset";
  // Success leaves through a redirect to /auth/done: signing in sets cookies, which
  // re-renders this route, and the (now spent) link would otherwise show "expired".
  let done: string | null = null;
  try {
    const db = authAdmin();
    const state = await peekLink(db, purpose, token);
    if (state !== "ok") return { status: "error", message: state === "unavailable" ? "Password reset is temporarily unavailable. Please try again in a minute." : "This link has expired or was already used. Request a new one." };
    const breach = await newPasswordBreachProblem(password);
    if (breach) return { status: "error", message: breach, fieldErrors: { password: breach } };
    const used = await consumeLink(db, purpose, token);
    if (used.status !== "ok") return { status: "error", message: "This link has expired or was already used. Request a new one." };
    const weak = passwordProblem(password, { email: used.email });
    if (weak) {
      // The link is spent; send a fresh one so the owner is not stranded.
      const account = await lookupAccount(db, used.email).catch(() => null);
      if (account) await sendPasswordReset(db, { id: account.id, email: used.email, name: account.displayName }, invite).catch(() => undefined);
      return { status: "error", message: `${weak} We’ve emailed you a fresh link to try again.` };
    }
    const { error } = await db.auth.admin.updateUserById(used.userId, { password, email_confirm: true });
    if (error) return { status: "error", message: "Your new password could not be saved. Request a new link and try again." };
    await revokeSessions(db, used.userId).catch(() => undefined);
    await recordSigninOutcome(used.email, "verified");
    const account = await lookupAccount(db, used.email).catch(() => null);
    await sendPasswordChanged(used.email, account?.displayName ?? null).catch(() => undefined);
    if (invite) {
      done = "/auth/done?kind=invite";
    } else {
      const supabase = await createClient();
      const signedIn = !(await supabase.auth.signInWithPassword({ email: used.email, password })).error;
      if (signedIn) await stampMemberActivity();
      done = signedIn ? "/auth/done?kind=password-signed-in" : "/auth/done?kind=password";
    }
  } catch { return { status: "error", message: genericError }; }
  redirect(done);
}
/** This browser stops receiving the member's personal alerts (other devices stay linked). */
async function unlinkThisBrowser(supabase: Awaited<ReturnType<typeof createClient>>) {
  try {
    const { data } = await supabase.auth.getUser();
    await unlinkPushDevice(data?.user?.id);
  } catch { /* Sign-out never waits on push clean-up. */ }
}
export async function signOut() {
  try { const supabase = await createClient(); await unlinkThisBrowser(supabase); await supabase.auth.signOut(); } catch { /* Always return to a signed-out screen. */ }
  try { (await cookies()).delete(ACTIVITY_COOKIE.member); } catch { /* A missing cookie store must not block sign-out. */ }
  redirect("/login");
}
export async function signOutEverywhere() {
  try { const supabase = await createClient(); await unlinkThisBrowser(supabase); await supabase.auth.signOut({ scope: "global" }); } catch { /* Always return to a signed-out screen. */ }
  try { (await cookies()).delete(ACTIVITY_COOKIE.member); } catch { /* A missing cookie store must not block sign-out. */ }
  redirect("/login?signed-out=all");
}
