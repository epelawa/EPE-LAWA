import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { formAdminClient } from "./form-server";
import { publicConfig } from "./supabase";

/**
 * Staff step-up sessions for admin mode in the app.
 *
 * A step-up token is random (32 bytes), returned once to the app, and stored only as
 * a SHA-256 hash bound to the staff member and the Supabase auth session it was
 * issued for. It lasts 12 hours; danger-zone actions need one confirmed within the
 * last 15 minutes. Five wrong passwords in 15 minutes pause step-up for that account.
 *
 * Google sign-ins never see a password prompt: an account linked to Google (or a
 * session that was opened with Google) has no EPE LAWA password to confirm, so the
 * step-up is issued straight away (method "google"), still bound to that session.
 */
export const STEP_UP_TTL_MS = 12 * 60 * 60 * 1000;
export const STEP_UP_FRESH_MS = 15 * 60 * 1000;
export const FRESH_SIGN_IN_MS = 10 * 60 * 1000;
export const STEP_UP_MAX_FAILURES = 5;

export type JwtClaims = { sub?: string; session_id?: string; amr?: Array<{ method?: string; timestamp?: number }>; email?: string };

/** Payload of an access token that Supabase has already verified (/auth/v1/user answered for it). */
export function claimsOf(token: string): JwtClaims {
  try {
    const part = token.split(".")[1] ?? "";
    return JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as JwtClaims;
  } catch {
    return {};
  }
}

/** Most recent interactive sign-in (password, OTP or OAuth) recorded in the token, in ms. */
export function lastSignInMs(claims: JwtClaims): number {
  const times = (claims.amr ?? []).filter((entry) => entry && entry.method !== "token_refresh").map((entry) => Number(entry.timestamp) * 1000);
  return times.length ? Math.max(...times.filter(Number.isFinite)) : 0;
}

/** Sign-in methods Supabase records in the token's `amr` for Google (web OAuth or the app's ID token). */
const GOOGLE_AMR = new Set(["oauth", "id_token"]);

/** True when this account signs in with Google: a linked Google identity, or a session opened with Google. */
export function signsInWithGoogle(claims: JwtClaims, providers: readonly string[] | null | undefined): boolean {
  if ((providers ?? []).some((provider) => String(provider).toLowerCase() === "google")) return true;
  return (claims.amr ?? []).some((entry) => entry && typeof entry.method === "string" && GOOGLE_AMR.has(entry.method));
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

async function recentFailures(userId: string): Promise<number> {
  const db = formAdminClient();
  const since = new Date(Date.now() - STEP_UP_FRESH_MS).toISOString();
  const { count } = await db.from("staff_step_up_attempts").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("ok", false).gte("created_at", since);
  return count ?? 0;
}

async function recordAttempt(userId: string, ok: boolean): Promise<void> {
  await formAdminClient().from("staff_step_up_attempts").insert({ user_id: userId, ok });
}

/** Confirms the password with Supabase Auth itself (never stored or logged here). */
async function passwordMatches(email: string, password: string, userId: string): Promise<boolean> {
  if (!email || !password) return false;
  try {
    // Same project URL and public key as every other server call (names in .env.example).
    const { url, key } = publicConfig();
    const response = await fetch(`${url}/auth/v1/token?grant_type=password`, {
      method: "POST",
      cache: "no-store",
      headers: { apikey: key, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (!response.ok) return false;
    const data = (await response.json()) as { user?: { id?: string }; refresh_token?: string; access_token?: string };
    const ok = data.user?.id === userId;
    // The check created a throwaway session: end it straight away.
    if (data.access_token) {
      await fetch(`${url}/auth/v1/logout?scope=local`, { method: "POST", cache: "no-store", headers: { apikey: key, Authorization: `Bearer ${data.access_token}` } }).catch(() => undefined);
    }
    return ok;
  } catch {
    return false;
  }
}

export type StepUpMethod = "password" | "fresh_sign_in" | "google";

export type StepUpOutcome =
  | { ok: true; token: string; expiresAt: string; method: StepUpMethod }
  | { ok: false; reason: "password_required" | "wrong_password" | "locked" | "no_session"; message: string };

export async function issueStepUp(input: { userId: string; accessToken: string; email: string | null; password?: string; device?: string; providers?: readonly string[] | null }): Promise<StepUpOutcome> {
  const claims = claimsOf(input.accessToken);
  const sessionId = typeof claims.session_id === "string" ? claims.session_id : "";
  if (!sessionId || claims.sub !== input.userId) return { ok: false, reason: "no_session", message: "Sign in again to use admin mode." };
  if ((await recentFailures(input.userId)) >= STEP_UP_MAX_FAILURES) {
    return { ok: false, reason: "locked", message: "Too many wrong passwords. Wait 15 minutes, then try again." };
  }
  let method: StepUpMethod;
  if (signsInWithGoogle(claims, input.providers)) {
    method = "google";
  } else if (input.password) {
    const ok = await passwordMatches(input.email ?? "", input.password, input.userId);
    await recordAttempt(input.userId, ok);
    if (!ok) return { ok: false, reason: "wrong_password", message: "That password is not right. Try again." };
    method = "password";
  } else if (Date.now() - lastSignInMs(claims) <= FRESH_SIGN_IN_MS) {
    method = "fresh_sign_in";
  } else {
    return { ok: false, reason: "password_required", message: "Enter your password to open admin mode." };
  }
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + STEP_UP_TTL_MS).toISOString();
  const { error } = await formAdminClient().from("staff_step_up_sessions").insert({
    user_id: input.userId,
    auth_session_id: sessionId,
    token_hash: hashToken(token),
    method,
    device: input.device ? input.device.slice(0, 120) : null,
    expires_at: expiresAt,
  });
  if (error) return { ok: false, reason: "no_session", message: "Admin mode could not be opened. Try again in a moment." };
  return { ok: true, token, expiresAt, method };
}

/** Valid step-up for this member and this sign-in session (optionally confirmed within `freshMs`). */
export async function checkStepUp(userId: string, accessToken: string, token: string, freshMs?: number): Promise<"ok" | "missing" | "stale"> {
  if (!token || token.length < 20 || token.length > 200) return "missing";
  const claims = claimsOf(accessToken);
  const db = formAdminClient();
  const { data } = await db
    .from("staff_step_up_sessions")
    .select("id, user_id, auth_session_id, created_at, expires_at, revoked_at")
    .eq("token_hash", hashToken(token))
    .maybeSingle();
  const row = data as { id: string; user_id: string; auth_session_id: string; created_at: string; expires_at: string; revoked_at: string | null } | null;
  if (!row || row.user_id !== userId || row.revoked_at || row.auth_session_id !== claims.session_id || Date.parse(row.expires_at) <= Date.now()) return "missing";
  if (freshMs && Date.now() - Date.parse(row.created_at) > freshMs) return "stale";
  await db.from("staff_step_up_sessions").update({ last_used_at: new Date().toISOString() }).eq("id", row.id);
  return "ok";
}

export async function revokeStepUp(userId: string, token: string): Promise<void> {
  if (!token) return;
  await formAdminClient().from("staff_step_up_sessions").update({ revoked_at: new Date().toISOString() }).eq("user_id", userId).eq("token_hash", hashToken(token)).is("revoked_at", null);
}
