/**
 * Account lifecycle in the app — password reset, password change and account
 * deletion — through the website's /api/auth/mobile endpoint, so the same
 * token table, rate limits, lockouts and security emails apply as on
 * epelawa.com. Signed-in calls carry the member's own bearer JWT. Nothing
 * here holds a privileged key.
 */
import { errorMessage } from "../../lib/errors";
import { siteRequest } from "../../lib/http";
import { supabase } from "../../lib/supabase";
import { clearLibrary } from "../library/store";
import { releaseMemberDevice } from "../notifications/service";

export type AccountResult = { ok: true; message: string } | { ok: false; field?: string; message: string };

type Reply = { status?: string; message?: string; error?: string; field?: string };

async function call(intent: string, body: Record<string, unknown>, accessToken?: string | null): Promise<AccountResult> {
  try {
    // Never auto-retried: each of these sends an email or spends a code.
    const { ok, data } = await siteRequest<Reply>("/api/auth/mobile", {
      method: "POST",
      body: { intent, ...body },
      accessToken: accessToken ?? null,
      timeoutMs: 25_000,
      source: `auth_${intent}`,
    });
    if (ok && data?.status) return { ok: true, message: data.message ?? "" };
    return { ok: false, field: data?.field, message: data?.error ?? "That didn't work just now. Please try again in a minute." };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

const normalise = (email: string) => email.trim().toLowerCase();

export function requestPasswordReset(email: string): Promise<AccountResult> {
  return call("reset_request", { email: normalise(email) });
}

/** Spend the emailed code, save the new password, then sign in on this phone. */
export async function completePasswordReset(email: string, code: string, password: string): Promise<AccountResult & { signedIn?: boolean }> {
  const result = await call("reset_complete", { email: normalise(email), token: code.replace(/\s/g, ""), password });
  if (!result.ok) return result;
  // The remembered password on this phone is the old one by definition: drop it so
  // the next launch never auto-fills a password that can no longer work.
  await import("./remember").then((m) => m.forgetSavedLogin()).catch(() => undefined);
  const { error } = await supabase().auth.signInWithPassword({ email: normalise(email), password }).catch(() => ({ error: true }));
  return { ...result, signedIn: !error };
}

async function currentSession() {
  const { data } = await supabase().auth.getSession();
  return data.session;
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<AccountResult> {
  const session = await currentSession();
  if (!session?.user.email) return { ok: false, message: "Your session has ended. Sign in again to change your password." };
  const result = await call("change_password", { currentPassword, newPassword }, session.access_token);
  if (!result.ok) return result;
  // The server ended every session (other phones included); carry on here with the new password.
  const { error } = await supabase().auth.signInWithPassword({ email: session.user.email, password: newPassword }).catch(() => ({ error: true }));
  if (error) {
    await supabase().auth.signOut({ scope: "local" }).catch(() => undefined);
    return { ok: true, message: "Your password has been changed. Please sign in again with the new password." };
  }
  return result;
}

/** True when the account can sign in with a password (email sign-up); Google-only accounts have none. */
export function accountHasPassword(session: { user?: { app_metadata?: Record<string, unknown> } } | null): boolean {
  const meta = session?.user?.app_metadata ?? {};
  const providers = Array.isArray(meta.providers) ? meta.providers : [meta.provider];
  return providers.includes("email");
}

export async function deleteAccount(password: string, confirm: string): Promise<AccountResult> {
  const session = await currentSession();
  if (!session) return { ok: false, message: "Your session has ended. Sign in again to delete your account." };
  const result = await call("delete_account", { password, confirm }, session.access_token);
  if (!result.ok) return result;
  // A deleted account leaves nothing on this phone: chat keys, saved chats and media go for good.
  await import("../chat/engine").then((m) => m.wipeChatsOnDevice({ retire: false })).catch(() => undefined);
  await supabase().auth.signOut({ scope: "local" }).catch(() => undefined);
  clearLibrary();
  return result;
}

/** Sign out of every phone and browser, not just this one. */
export async function signOutEverywhere(): Promise<void> {
  // Detach this phone from the account's alerts while the session still works.
  await releaseMemberDevice(await currentSession().catch(() => null));
  try {
    await supabase().auth.signOut({ scope: "global" });
  } catch {
    await supabase().auth.signOut({ scope: "local" }).catch(() => undefined);
  }
}

/** Same rules as the website's password policy; the server re-checks everything. */
export function passwordChecks(password: string) {
  return [
    { label: "10+ characters", ok: password.length >= 10 },
    { label: "A letter", ok: /\p{L}/u.test(password) },
    { label: "A number", ok: /\d/.test(password) },
    { label: "A symbol", ok: /[^\p{L}\p{M}\d\s]/u.test(password) },
  ];
}

/** 0–4 for the strength meter: the four rules, with a bonus step for length. */
export function passwordStrength(password: string): { score: number; label: string } {
  if (!password) return { score: 0, label: "" };
  const passed = passwordChecks(password).filter((c) => c.ok).length;
  // Too short is always weak, however varied the characters are.
  const score = Math.max(1, password.length < 10 ? Math.min(passed, 1) : passed);
  return { score, label: ["", "Weak", "Fair", "Good", "Strong"][score] ?? "" };
}
