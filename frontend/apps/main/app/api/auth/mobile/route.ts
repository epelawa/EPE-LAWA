import { formRateAllowance, formRateMessage } from "../../../../lib/form-server";
import { availabilityFromRpc, isValidHandle, normalizeHandle } from "../../../../lib/member-handle";
import { passwordProblem } from "../../../../lib/password-policy";
import { nameProblem } from "../../../../lib/live-validation";
import { createClient } from "../../../../lib/supabase";
import {
  authAdmin, consumeSignupCode, lookupAccount, markConfirmed, sendSignupVerification,
} from "../../../../lib/auth-email/service";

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

export async function POST(request: Request) {
  if (!sanctionedApp(request)) return reply(403, { error: "Requests must come from the EPE LAWA app." });
  const raw = await request.text().catch(() => "");
  if (!raw || raw.length > MAX_BYTES) return reply(400, { error: "Check your details and try again." });
  let parsed: Record<string, unknown> | null = null;
  try { parsed = JSON.parse(raw) as Record<string, unknown>; } catch { parsed = null; }
  const intent = parsed?.intent;
  if (intent !== "signup" && intent !== "verify") return reply(400, { error: "Unsupported request." });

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
      if (userId) {
        const { error } = await db.auth.admin.updateUserById(userId, { password, user_metadata: { handle, display_name: displayName } });
        if (error) return reply(400, { error: "Check your details and try again." });
      } else {
        const { data: created, error } = await db.auth.admin.createUser({ email, password, email_confirm: false, user_metadata: { handle, display_name: displayName } });
        if (error || !created.user) return reply(400, { error: "Check your details and try again." });
        userId = created.user.id;
      }
      const outcome = await sendSignupVerification(db, { id: userId, email, name: displayName });
      if (outcome.status === "limited") return reply(429, { error: "Too many codes were requested for this address. Please wait an hour and try again." });
      if (outcome.status === "failed") return reply(503, { error: "We couldn't send the verification email right now. Please try again in a minute." });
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
    if (!(await markConfirmed(db, result.userId))) return reply(503, { error: "Your code was accepted, but we couldn't activate the account. Please try again shortly." });
    return reply(200, { status: "verified", message: "Your account is verified. Sign in to continue." });
  } catch {
    return reply(503, { error: "We couldn't complete that request. Check your details and try again." });
  }
}
