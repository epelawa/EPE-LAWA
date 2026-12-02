/**
 * Sign-in data access (master prompt Part 12). Reuses the existing Supabase
 * Auth project — no second user database. Account creation and password reset
 * stay with the website's verified email flows; the app deep-links to them
 * rather than building a parallel, weaker flow.
 */
import { supabase } from "../../lib/supabase";

export type SignInResult =
  | { ok: true }
  | { ok: false; message: string };

/** Friendly, non-leaky messages for the errors Supabase actually returns. */
export function authErrorMessage(code: string | undefined, status: number | undefined, fallback: string): string {
  if (status === 400) return "That email or password is not right. Check them and try again.";
  if (status === 422) return "Enter a valid email address and your password.";
  if (status === 429) return "Too many attempts. Please wait a moment and try again.";
  if (code === "email_not_confirmed") return "Your email is not confirmed yet. Follow the link we emailed you, or reset your password to get a new one.";
  return fallback;
}

export async function signIn(email: string, password: string): Promise<SignInResult> {
  const trimmed = email.trim().toLowerCase();
  const { error } = await supabase().auth.signInWithPassword({ email: trimmed, password });
  if (!error) return { ok: true };
  return {
    ok: false,
    message: authErrorMessage(error.code, error.status, "We couldn’t sign you in just now. Please try again."),
  };
}
