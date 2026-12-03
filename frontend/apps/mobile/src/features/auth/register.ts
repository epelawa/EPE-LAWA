/**
 * In-app registration through the website's signup pipeline. The app posts
 * to /api/auth/mobile — the same validation, rate limits and 6-digit
 * verification email the website uses — then signs in on the device with the
 * password the member chose and bootstraps the profile row through the
 * website's own RPC. Requests carry `x-epelawa-app: mobile` (see lib/http.ts);
 * no privileged key is involved anywhere.
 */
import { errorMessage } from "../../lib/errors";
import { siteRequest } from "../../lib/http";
import { supabase } from "../../lib/supabase";

export type RegisterInput = { email: string; password: string; handle: string; displayName: string };

export type RegisterResult =
  | { ok: true; stage: "notice"; message: string }
  | { ok: true; stage: "existing"; message: string }
  | { ok: true; stage: "verified"; message: string }
  | { ok: false; field?: string; message: string };

type Reply = { status?: string; message?: string; error?: string; field?: string };

async function call(intent: "signup" | "verify", body: Record<string, unknown>): Promise<RegisterResult> {
  try {
    // Never auto-retried: a repeated signup would send a second code email.
    const { ok, data } = await siteRequest<Reply>("/api/auth/mobile", {
      method: "POST",
      body: { intent, ...body },
      timeoutMs: 25_000,
      source: `auth_${intent}`,
    });
    if (ok && (data?.status === "notice" || data?.status === "existing" || data?.status === "verified")) {
      return { ok: true, stage: data.status, message: data.message ?? "" };
    }
    return { ok: false, field: data?.field, message: data?.error ?? "Account setup is temporarily unavailable. Please try again later." };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

export function register(input: RegisterInput): Promise<RegisterResult> {
  return call("signup", {
    email: input.email.trim().toLowerCase(),
    password: input.password,
    handle: input.handle.trim(),
    displayName: input.displayName.trim(),
  });
}

export function verifyCode(email: string, token: string): Promise<RegisterResult> {
  return call("verify", { email: email.trim().toLowerCase(), token: token.replace(/\s/g, "") });
}

/** After verification: device-side session, then the website's profile RPC (x-epelawa-app flow complete). */
export async function signInAfterVerification(email: string, password: string): Promise<{ ok: boolean; message: string }> {
  const client = supabase();
  try {
    const { error } = await client.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    if (error) return { ok: false, message: "Your account is verified. Please sign in to continue." };
    const { data: bootstrapped, error: bootstrapError } = await client.rpc("bootstrap_verified_member_profile");
    // The profile may already exist (trigger or prior bootstrap); the session is valid either way.
    if (bootstrapError || bootstrapped === true) return { ok: true, message: "Welcome to EPE LAWA." };
    return { ok: false, message: "Your account is ready, but profile setup could not be confirmed. Try again in a minute or contact support." };
  } catch {
    return { ok: false, message: "Your account is verified. Reconnect and sign in to continue." };
  }
}
