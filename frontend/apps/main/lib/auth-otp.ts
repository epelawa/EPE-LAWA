/**
 * Signup verification by 6-digit code. The handlers take their I/O as
 * arguments so the rules below are testable without a database:
 *
 * - malformed input is refused before anything is contacted;
 * - wrong, expired and locked codes never redirect and never reveal whether
 *   the address has an account;
 * - resend answers identically whether or not an account is waiting;
 * - a code is never echoed back in any response.
 */

export type AuthState = {
  status: "idle" | "error" | "notice";
  message: string;
  fieldErrors?: Partial<Record<"email" | "password" | "displayName" | "handle", string>>;
  values?: { handle?: string; email?: string; displayName?: string };
  /** Seconds until another code may be requested. */
  resendIn?: number;
  /** Seconds the newest code stays valid. */
  expiresIn?: number;
  /** Where the success screen's "Continue" goes (always a fixed local path). */
  next?: string;
};
export type EmailOtpOutcome = AuthState | { redirectTo: "/dashboard" | "/login?verified=1" };

/** Opaque credentials bound to the used challenge (applied while confirming). */
export type BoundAttempt = { passwordHash: string; meta: { handle?: string; display_name?: string } | null };
export type CodeCheck = { status: "ok"; userId: string; email: string; attempt?: BoundAttempt } | { status: "invalid"; remaining?: number } | { status: "expired" | "locked" | "unavailable" };
export type ResendResult = { status: "sent" | "cooldown" | "limited" | "failed" | "skipped"; retryAfter?: number };

export type VerifyDeps = {
  consume: (email: string, code: string) => Promise<CodeCheck>;
  confirm: (userId: string, attempt?: BoundAttempt) => Promise<boolean>;
  startSession: (email: string) => Promise<boolean>;
  afterConfirm?: (email: string) => Promise<void>;
};
export type ResendDeps = { resend: (email: string) => Promise<ResendResult> };

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const OTP_LENGTH = 6;
export const OTP_TTL_SECONDS = 300;
export const RESEND_SECONDS = 60;
const invalidEmailMessage = "Enter a valid email address.";
export const resendNoticeMessage = "If this address is waiting for confirmation, a new 6-digit code is on its way. Check your inbox and spam folder.";
const resendErrorMessage = "We couldn’t send a new code right now. Please try again in a minute.";

function field(data: FormData, key: string): string {
  const value = data.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function validEmail(email: string): boolean {
  return email.length <= 254 && emailPattern.test(email);
}

function waitText(seconds: number): string {
  if (seconds >= 120) return `${Math.ceil(seconds / 60)} minutes`;
  return seconds === 1 ? "1 second" : `${seconds} seconds`;
}

export async function handleResendSignupVerification(data: FormData, deps: ResendDeps): Promise<AuthState> {
  const email = field(data, "email").toLowerCase();
  if (!validEmail(email)) return { status: "error", message: invalidEmailMessage };
  try {
    const result = await deps.resend(email);
    const values = { email };
    if (result.status === "cooldown") {
      const wait = Math.max(1, result.retryAfter ?? RESEND_SECONDS);
      return { status: "notice", message: `A code was sent a moment ago. You can ask for another in ${waitText(wait)}.`, values, resendIn: wait };
    }
    if (result.status === "limited") return { status: "error", message: "Too many codes were requested for this address. Please wait an hour and try again.", values, resendIn: result.retryAfter ?? 3600 };
    if (result.status === "failed") return { status: "error", message: resendErrorMessage, values, resendIn: result.retryAfter ?? 0 };
    // "sent" and "skipped" (no account waiting) look the same on screen.
    return { status: "notice", message: resendNoticeMessage, values, resendIn: RESEND_SECONDS, expiresIn: OTP_TTL_SECONDS };
  } catch {
    return { status: "error", message: resendErrorMessage, values: { email } };
  }
}

export async function handleVerifyEmailOtp(data: FormData, deps: VerifyDeps & ResendDeps): Promise<EmailOtpOutcome> {
  if (field(data, "intent") === "resend") return handleResendSignupVerification(data, deps);
  const email = field(data, "email").toLowerCase();
  const token = field(data, "token").replace(/\s/g, "");
  if (!validEmail(email) || !new RegExp(`^\\d{${OTP_LENGTH}}$`).test(token)) {
    return { status: "error", message: `Enter the ${OTP_LENGTH}-digit code from your email.`, values: { email } };
  }
  try {
    const result = await deps.consume(email, token);
    const values = { email };
    if (result.status === "expired") return { status: "error", message: "This code has expired. Tap “Resend code” for a new one.", values, resendIn: 0 };
    if (result.status === "locked") return { status: "error", message: "Too many wrong tries for this code. Tap “Resend code” for a new one.", values, resendIn: 0 };
    if (result.status === "unavailable") return { status: "error", message: "Verification is temporarily unavailable. Please try again in a minute.", values };
    if (result.status === "invalid") {
      const left = typeof result.remaining === "number" && result.remaining > 0 ? ` ${result.remaining} ${result.remaining === 1 ? "try" : "tries"} left.` : "";
      return { status: "error", message: `That code isn’t right. Check the latest email and try again.${left}`, values };
    }
    if (result.status !== "ok") return { status: "error", message: "Verification is temporarily unavailable. Please try again in a minute.", values };
    if (!(await deps.confirm(result.userId, result.attempt))) return { status: "error", message: "Your code was accepted, but we couldn’t activate the account. Please try again shortly.", values };
    if (deps.afterConfirm) await deps.afterConfirm(result.email).catch(() => undefined);
    return { redirectTo: (await deps.startSession(result.email)) ? "/dashboard" : "/login?verified=1" };
  } catch {
    return { status: "error", message: "We couldn’t complete that request. Check your details and try again." };
  }
}
