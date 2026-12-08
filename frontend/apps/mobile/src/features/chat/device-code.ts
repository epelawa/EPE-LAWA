/**
 * New phone, encrypted chats: approve it with a 6-digit code emailed to the
 * account, when no other approved phone is at hand. The website checks the
 * member's own sign-in, binds the code to this phone's device id, allows 5
 * tries and 10 minutes, and tells the member's other phones (and their email)
 * once it's approved. Never retried automatically: each call sends an email or
 * spends a try.
 */
import { errorMessage } from "../../lib/errors";
import { siteRequest } from "../../lib/http";
import { supabase } from "../../lib/supabase";

export type DeviceCodeResult = { ok: true; approved: boolean; message: string } | { ok: false; message: string; retryAfter?: number };

type Reply = { status?: string; message?: string; error?: string; retryAfter?: number };

async function call(intent: "device_code_send" | "device_code_verify", body: Record<string, unknown>): Promise<DeviceCodeResult> {
  try {
    const { data: auth } = await supabase().auth.getSession();
    if (!auth.session) return { ok: false, message: "Your session has ended. Sign in again, then ask for a new code." };
    const { ok, data } = await siteRequest<Reply>("/api/auth/mobile", {
      method: "POST",
      body: { intent, ...body },
      accessToken: auth.session.access_token,
      timeoutMs: 25_000,
      source: `auth_${intent}`,
    });
    if (ok && data?.status) return { ok: true, approved: data.status === "approved", message: data.message ?? "" };
    return { ok: false, message: data?.error ?? "That didn't work just now. Please try again in a minute.", retryAfter: data?.retryAfter };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

export function requestDeviceCode(deviceId: number): Promise<DeviceCodeResult> {
  return call("device_code_send", { deviceId });
}

export function verifyDeviceCode(deviceId: number, code: string): Promise<DeviceCodeResult> {
  return call("device_code_verify", { deviceId, code: code.replace(/\s/g, "") });
}
