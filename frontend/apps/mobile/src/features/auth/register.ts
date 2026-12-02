/**
 * In-app registration through the website's signup pipeline (master prompt
 * Part 12/15). The app posts to /api/auth/mobile — the same validation, rate
 * limits and 6-digit verification email the website uses — then signs in on
 * the device with the password the member chose and bootstraps the profile
 * row through the website's own RPC. Sessions rest in SecureStore via the
 * shared Supabase client; no privileged key is involved anywhere.
 */

import { siteUrl } from "../map-ai/client";
import { supabase } from "../../lib/supabase";

export type RegisterInput = { email: string; password: string; handle: string; displayName: string };

export type RegisterResult =
  | { ok: true; stage: "notice"; message: string }
  | { ok: true; stage: "existing"; message: string }
  | { ok: true; stage: "verified"; message: string }
  | { ok: false; field?: string; message: string };

async function call(intent: "signup" | "verify", body: Record<string, unknown>): Promise<RegisterResult> {
  try {
    const response = await fetch(`${siteUrl()}/api/auth/mobile`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-epelawa-app": "mobile" },
      body: JSON.stringify({ intent, ...body }),
    });
    const data = (await response.json().catch(() => null)) as { status?: string; message?: string; error?: string; field?: string } | null;
    if (response.ok && data?.status === "notice") return { ok: true, stage: "notice", message: data.message ?? "" };
    if (response.ok && data?.status === "existing") return { ok: true, stage: "existing", message: data.message ?? "" };
    if (response.ok && data?.status === "verified") return { ok: true, stage: "verified", message: data.message ?? "" };
    return { ok: false, field: data?.field, message: data?.error ?? "Account setup is temporarily unavailable. Please try again later." };
  } catch {
    return { ok: false, message: "You appear to be offline. Reconnect and try again." };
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

/** After verification: device-side session, then the website's profile RPC. */
export async function signInAfterVerification(email: string, password: string): Promise<{ ok: boolean; message: string }> {
  const client = supabase();
  const { error } = await client.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
  if (error) {
    // Verified but sign-in failed: send the member to sign in normally.
    return { ok: false, message: "Your account is verified. Please sign in to continue." };
  }
  const { data: bootstrapped, error: bootstrapError } = await client.rpc("bootstrap_verified_member_profile");
  if (bootstrapError) {
    // The profile may already exist (trigger or prior bootstrap); the session is valid either way.
    return { ok: true, message: "Welcome to EPE LAWA." };
  }
  return bootstrapped === true
    ? { ok: true, message: "Welcome to EPE LAWA." }
    : { ok: false, message: "Your account is ready, but profile setup could not be confirmed. Try again in a minute or contact support." };
}
