/**
 * Sign-in data access. Reuses the existing Supabase Auth project — no second
 * user database. Password reset stays with the website's verified email flow;
 * the app hands off to it rather than building a parallel, weaker flow.
 */
import { supabase } from "../../lib/supabase";

export type SignInResult = { ok: true } | { ok: false; message: string };

/** Friendly, non-leaky messages for the errors Supabase actually returns. */
export function authErrorMessage(code: string | undefined, status: number | undefined, fallback: string): string {
  if (code === "email_not_confirmed") return "Your email is not confirmed yet. Follow the link we emailed you, or reset your password to get a new one.";
  if (status === 0 || code === "unexpected_failure" && !status) return "You appear to be offline. Check your connection and try again.";
  if (status === 400 || code === "invalid_credentials") return "That email or password is not right. Check them and try again.";
  if (status === 422) return "Enter a valid email address and your password.";
  if (status === 429) return "Too many attempts. Please wait a moment and try again.";
  if (status && status >= 500) return "Sign-in is temporarily unavailable. Please try again shortly.";
  return fallback;
}

export async function signIn(email: string, password: string): Promise<SignInResult> {
  const trimmed = email.trim().toLowerCase();
  try {
    const { error } = await supabase().auth.signInWithPassword({ email: trimmed, password });
    if (!error) return { ok: true };
    const status = (error as { status?: number }).status;
    return {
      ok: false,
      message: authErrorMessage(error.code, status, "We couldn’t sign you in just now. Please try again."),
    };
  } catch {
    return { ok: false, message: "You appear to be offline. Check your connection and try again." };
  }
}
