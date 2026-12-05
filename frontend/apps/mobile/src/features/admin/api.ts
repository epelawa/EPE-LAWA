/**
 * Admin mode data layer.
 *
 * - `adminAction` calls the website's /api/mobile/admin route for the few jobs that
 *   need a server secret (Live via Cloudflare, push alerts to everyone, support email).
 *   It sends the member's fresh access token; the server re-checks admin access.
 * - `staffRpc` / `staffRows` talk to Supabase directly with the member's session.
 *   RLS and the staff RPCs decide, exactly as for the website admin, so the app can
 *   never do more than the person is allowed to.
 */
import { supabase } from "../../lib/supabase";
import { siteRequest } from "../../lib/http";
import { AppError } from "../../lib/errors";

export class AdminError extends Error {}

async function accessToken(): Promise<string> {
  const { data } = await supabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new AdminError("Sign in again to use admin mode.");
  return token;
}

export type ActionResult = { ok: boolean; message?: string; status?: string } & Record<string, unknown>;

export async function adminAction<T extends ActionResult = ActionResult>(action: string, body: Record<string, unknown> = {}, timeoutMs = 25_000): Promise<T> {
  let response;
  try {
    response = await siteRequest<T>("/api/mobile/admin", { method: "POST", body: { ...body, action }, accessToken: await accessToken(), timeoutMs, source: `admin:${action}` });
  } catch (error) {
    if (error instanceof AdminError) throw error;
    if (error instanceof AppError && error.kind === "offline") throw new AdminError("You are offline. Connect to the internet and try again.");
    throw new AdminError("The server did not answer. Try again in a moment.");
  }
  const data = response.data;
  if (!data) throw new AdminError("The server sent an empty answer. Try again.");
  if (response.status === 401 || response.status === 403) throw new AdminError(data.message ?? "This account does not have admin access.");
  return data;
}

/** Plain-language text for a database refusal. */
export function refusal(error: { message?: string; code?: string } | null): string {
  const message = error?.message ?? "";
  if (/forbidden|permission|not allowed|denied|42501/i.test(message) || error?.code === "42501") return "Your role does not allow this.";
  if (/stale|changed|not found|no rows/i.test(message)) return "This item changed meanwhile. Pull down to refresh.";
  return "That did not save. Check your connection and try again.";
}

export async function staffRpc<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase().rpc(name, args);
  if (error) throw new AdminError(refusal(error));
  return data as T;
}

export async function staffRows<T>(query: PromiseLike<{ data: T[] | null; error: { message?: string; code?: string } | null }>): Promise<T[]> {
  const { data, error } = await query;
  if (error) throw new AdminError(refusal(error));
  return data ?? [];
}

export function adminErrorText(error: unknown): string {
  return error instanceof AdminError ? error.message : "Something went wrong. Try again.";
}
