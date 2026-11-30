"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "../../lib/supabase";
import { siteUrl } from "../../lib/site";
import { ACTIVITY_COOKIE, ACTIVITY_COOKIE_MAX_AGE_SECONDS } from "../../lib/session-policy";
import { mapAuthProviderError } from "./auth-error";
import { formRateAllowance, formRateMessage, formRateUnavailableMessage } from "../../lib/form-server";
import { admitSigninAttempt, normaliseSigninEmail, recordSigninOutcome, signinBusyMessage, signinLockExitAllowed, signinLockedMessage, type SigninOutcome } from "../../../admin/lib/signin-throttle";
import { signinHumanCheckFailedMessage, verifySigninHumanCheck } from "../../lib/human-check";
import { availabilityFromRpc, isValidHandle, normalizeHandle } from "../../lib/member-handle";
import { handleResendSignupVerification, handleVerifyEmailOtp, type AuthState } from "../../lib/auth-otp";
import { safeAuthNext } from "../../lib/safe-auth-next";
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
function signupValidationError(input: { email: string; password: string; handle: string; displayName: string }): string | null {
  if (!input.displayName) return "Enter your name to create an account.";
  if (input.displayName.length > 60) return "Your name must be 60 characters or fewer.";
  if (!isValidHandle(input.handle)) return "Choose a handle with 3–24 letters, numbers or underscores.";
  if (!validEmail(input.email)) return "Enter a valid email address.";
  if (input.password.length < 10) return "Use a password with at least 10 characters.";
  if (input.password.length > 128) return "Use a password with no more than 128 characters.";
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
  const validationError = signupValidationError({ email, password, handle, displayName });
  if (validationError) return { status: "error", message: validationError };
  if (!(await formRateAllowance("auth_signup"))) return { status: "error", message: await formRateMessage() };
  const availability = await checkHandleAvailability(handle);
  if (availability === "taken") return { status: "error", message: "That handle is already in use. Choose another handle." };
  if (availability !== "available") return { status: "error", message: "Handle availability could not be checked because account setup is temporarily unavailable. Please try again later." };
  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.signUp({
      email, password,
      options: { emailRedirectTo: authCallbackUrl("/dashboard"), data: { handle, display_name: displayName } },
    });
    if (error) return { status: "error", message: mapAuthProviderError(error, "signup") };
    // Hand straight to the OTP card: the confirmation email is sent at this moment,
    // and the card offers verify + resend so nothing waits on a second page load.
    return { status: "notice", message: "Enter the one-time code from the confirmation email we just sent to your inbox to activate your sign-in. If it has not arrived in a few minutes, resend it from the card below.", values: { email } };
  } catch (error) { return { status: "error", message: mapAuthProviderError(error, "signup") }; }
}
export async function completeVerifiedMemberHandle(_state: AuthState, data: FormData): Promise<AuthState> {
  const handle = normalizeHandle(field(data, "handle"));
  const displayName = field(data, "displayName");
  const nextPath = safeAuthNext(field(data, "next") || null);
  const values = { handle, displayName };
  if (!displayName || displayName.length > 60) return { status: "error", message: "Enter a display name of 1–60 characters.", values };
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
    if (bootstrapError || created !== true) return { status: "error", message: "Your profile details were saved, but profile setup could not be confirmed. Try again later or contact support.", values };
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
  if ((await verifySigninHumanCheck(data)) === "fail") return { status: "error", message: signinHumanCheckFailedMessage, values: { email } };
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
        return { status: "notice", message: "Enter the one-time code we sent to this address to confirm your email and finish signing in. If it has not arrived in a few minutes, resend it from the card below.", values: { email } };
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
  try {
    const supabase = await createClient();
    await supabase.auth.resetPasswordForEmail(email, { redirectTo: authCallbackUrl("/auth/new-password") });
    return { status: "notice", message: "If an account exists for that address, password-reset instructions may be sent. Delivery depends on this project’s configured email provider." };
  } catch { return { status: "error", message: genericError }; }
}
export async function resendSignupVerification(_state: AuthState, data: FormData): Promise<AuthState> {
  if (!(await formRateAllowance("auth_resend"))) return { status: "error", message: await formRateMessage() };
  return handleResendSignupVerification(data, createClient, authCallbackUrl("/dashboard"));
}
export async function updatePassword(_state: AuthState, data: FormData): Promise<AuthState> {
  const password = passwordField(data);
  if (password.length < 10 || password.length > 128) return { status: "error", message: "Use a password between 10 and 128 characters." };
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { status: "error", message: "Your recovery session is missing or expired. Request a new password reset." };
    const { error } = await supabase.auth.updateUser({ password });
    if (error) return { status: "error", message: genericError };
    // A completed reset proves control of the inbox, so it lifts any sign-in lock.
    if (user.email) await recordSigninOutcome(user.email, "verified");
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
  const outcome = await handleVerifyEmailOtp(data, createClient, authCallbackUrl("/dashboard"));
  if ("redirectTo" in outcome) {
    // A valid emailed code proves control of the address: lift any sign-in lock on it.
    await recordSigninOutcome(normaliseSigninEmail(field(data, "email")), "verified");
    redirect(outcome.redirectTo);
  }
  return outcome;
}
export async function signOut() {
  try { const supabase = await createClient(); await supabase.auth.signOut(); } catch { /* Always return to a signed-out screen. */ }
  try { (await cookies()).delete(ACTIVITY_COOKIE.member); } catch { /* A missing cookie store must not block sign-out. */ }
  redirect("/login");
}
export async function signOutEverywhere() {
  try { const supabase = await createClient(); await supabase.auth.signOut({ scope: "global" }); } catch { /* Always return to a signed-out screen. */ }
  try { (await cookies()).delete(ACTIVITY_COOKIE.member); } catch { /* A missing cookie store must not block sign-out. */ }
  redirect("/login?signed-out=all");
}
