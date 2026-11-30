import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { safeAdminNextPath } from "./admin-path";

/**
 * Staff Google sign-in, PKCE flow against Supabase Auth (no client SDK, so the
 * session ends up only in the host-only admin cookie, never in a member cookie).
 *
 *   start:    random state + code verifier → short-lived host-only cookie,
 *             browser → Supabase /authorize (Google) with the S256 challenge.
 *   callback: state from the return URL must equal the cookie's (constant-time),
 *             the cookie must be fresh, then the code is exchanged with the
 *             verifier and the normal staff checks decide (never Google alone).
 */
export const ADMIN_OAUTH_COOKIE = "__Host-epelawa-admin-oauth";
export const ADMIN_OAUTH_TTL_SECONDS = 600;
export const ADMIN_GOOGLE_CALLBACK_PATH = "/admin/auth/google";

export type AdminOAuthPending = { state: string; verifier: string; next: string; expiresAt: number };

const b64url = (bytes: Buffer) => bytes.toString("base64url");

export function pkceChallenge(verifier: string): string {
  return b64url(createHash("sha256").update(verifier).digest());
}

/** Hosts that may receive the Google return (the cookie is host-only, so start and callback must share one). */
export function trustedAdminOrigin(host: string | null | undefined, proto: string | null | undefined, fallback: string): string {
  const h = (host ?? "").trim().toLowerCase();
  const scheme = proto === "http" && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(h) ? "http" : "https";
  const ok = /^(www\.)?epelawa\.com$/.test(h)
    || /^epe-lawa(-[a-z0-9-]+)?-epe-lawa\.vercel\.app$/.test(h)
    || /^(epelawa|epe-lawa)\.vercel\.app$/.test(h)
    || /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(h);
  if (ok) return `${scheme}://${h}`;
  try { return new URL(fallback).origin; } catch { return "https://epelawa.com"; }
}

export function createAdminOAuthStart(input: { supabaseUrl: string; origin: string; next: unknown; now?: number }) {
  const state = b64url(randomBytes(24));
  const verifier = b64url(randomBytes(48));
  const pending: AdminOAuthPending = {
    state,
    verifier,
    next: safeAdminNextPath(input.next),
    expiresAt: Math.floor((input.now ?? Date.now()) / 1000) + ADMIN_OAUTH_TTL_SECONDS,
  };
  const redirectTo = `${input.origin}${ADMIN_GOOGLE_CALLBACK_PATH}?state=${encodeURIComponent(state)}`;
  const authorize = new URL("/auth/v1/authorize", input.supabaseUrl);
  authorize.searchParams.set("provider", "google");
  authorize.searchParams.set("redirect_to", redirectTo);
  authorize.searchParams.set("code_challenge", pkceChallenge(verifier));
  authorize.searchParams.set("code_challenge_method", "s256");
  authorize.searchParams.set("prompt", "select_account");
  return { pending, cookieValue: b64url(Buffer.from(JSON.stringify(pending))), authorizeUrl: authorize.toString() };
}

export function readAdminOAuthCookie(value: string | undefined, now = Date.now()): AdminOAuthPending | null {
  if (!value || value.length > 1024 || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Partial<AdminOAuthPending>;
    if (typeof parsed.state !== "string" || typeof parsed.verifier !== "string" || typeof parsed.expiresAt !== "number") return null;
    if (parsed.expiresAt < Math.floor(now / 1000)) return null;
    return { state: parsed.state, verifier: parsed.verifier, next: safeAdminNextPath(parsed.next), expiresAt: parsed.expiresAt };
  } catch {
    return null;
  }
}

export function oauthStateMatches(expected: string, received: string | null): boolean {
  if (!received) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

/** Outcome shown on /admin/login after an unsuccessful Google return. */
export type AdminGoogleIssue = "cancelled" | "expired" | "denied" | "error";

export function adminGoogleReturnIssue(params: URLSearchParams): AdminGoogleIssue | null {
  const error = params.get("error");
  if (!error) return null;
  return error === "access_denied" ? "cancelled" : "error";
}

export const adminGoogleIssueMessage: Record<AdminGoogleIssue, string> = {
  cancelled: "Google sign-in was cancelled. You can try again or use your email and password.",
  expired: "That Google sign-in took too long or was started in another tab. Please try again.",
  denied: "That Google account does not have staff access. Sign in with an authorised staff account.",
  error: "Google sign-in could not be completed. Please try again or use your email and password.",
};
