import { createHmac, hkdfSync, randomBytes, randomInt } from "node:crypto";

/**
 * Codes and link tokens for EPE LAWA's own auth emails.
 *
 * - Codes: 6 digits from the OS CSPRNG. Links: 32 random bytes (base64url).
 * - Only keyed hashes are stored: HMAC-SHA-256 with a server-only pepper, bound
 *   to purpose and address, so a leaked table row cannot be replayed or brute
 *   forced offline without the pepper.
 * - The pepper is AUTH_TOKEN_SECRET when set, else derived (HKDF) from the
 *   service-role key, which is already server-only. It is never logged.
 */

export const CODE_LENGTH = 6;
export const CODE_TTL_SECONDS = 5 * 60;
export const SIGNUP_LINK_TTL_SECONDS = 60 * 60;
export const RESET_LINK_TTL_SECONDS = 30 * 60;
/** The 6-digit code in an app-requested reset email. */
export const RESET_CODE_TTL_SECONDS = 10 * 60;
export const INVITE_LINK_TTL_SECONDS = 48 * 60 * 60;
export const RESEND_COOLDOWN_SECONDS = 60;
/** The 6-digit code that approves a new phone for encrypted chats. */
export const DEVICE_CODE_TTL_SECONDS = 10 * 60;

export type TokenPurpose = "signup" | "reset" | "invite" | "notice" | "device";

function pepper(env: NodeJS.ProcessEnv = process.env): Buffer {
  const explicit = env.AUTH_TOKEN_SECRET?.trim();
  if (explicit && Buffer.byteLength(explicit) >= 32) return Buffer.from(explicit);
  const base = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!base || base.length < 32) throw new Error("auth token pepper unavailable");
  return Buffer.from(hkdfSync("sha256", base, "epelawa-auth-email", "auth-email-tokens-v1", 32));
}

function keyed(parts: string[], env?: NodeJS.ProcessEnv): string {
  return createHmac("sha256", pepper(env)).update(parts.join("\u0000")).digest("hex");
}

export function newCode(): string {
  return String(randomInt(0, 10 ** CODE_LENGTH)).padStart(CODE_LENGTH, "0");
}

export function newLinkToken(): string {
  return randomBytes(32).toString("base64url");
}

export function codeDigest(purpose: TokenPurpose, email: string, code: string, env?: NodeJS.ProcessEnv): string {
  return keyed(["code", purpose, email.trim().toLowerCase(), code], env);
}

export function linkDigest(purpose: TokenPurpose, token: string, env?: NodeJS.ProcessEnv): string {
  return keyed(["link", purpose, token], env);
}

export function validCodeShape(code: string): boolean {
  return new RegExp(`^\\d{${CODE_LENGTH}}$`).test(code);
}

export function validLinkShape(token: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(token);
}
