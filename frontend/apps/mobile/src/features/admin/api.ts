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
import { SERVER_BEHIND_MESSAGE, isServerBehind } from "../../lib/server-version";
import { onlineManager } from "@tanstack/react-query";
import { QUEUEABLE_ACTIONS, QUEUEABLE_RPCS, announceQueued, isNetworkFailure, registerActionSender, useOfflineQueue } from "./offline-queue";

export class AdminError extends Error {}

async function accessToken(): Promise<string> {
  const { data } = await supabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new AdminError("Sign in again to use admin mode.");
  return token;
}

export type ActionResult = { ok: boolean; message?: string; status?: string } & Record<string, unknown>;

export async function adminAction<T extends ActionResult = ActionResult>(action: string, body: Record<string, unknown> = {}, timeoutMs = 25_000): Promise<T> {
  // Offline: safe decisions are kept on the phone and sent later.
  if (QUEUEABLE_ACTIONS.has(action) && !onlineManager.isOnline()) {
    useOfflineQueue.getState().add({ kind: "action", name: action, args: body });
    announceQueued(action);
    return { ok: true, queued: true, message: "Saved on this phone. It will be sent when you are back online." } as unknown as T;
  }
  let response;
  try {
    response = await siteRequest<T>("/api/mobile/admin", { method: "POST", body: { ...body, action }, accessToken: await accessToken(), timeoutMs, source: `admin:${action}` });
  } catch (error) {
    if (error instanceof AdminError) throw error;
    if (error instanceof AppError && error.kind === "offline") {
      if (QUEUEABLE_ACTIONS.has(action)) {
        useOfflineQueue.getState().add({ kind: "action", name: action, args: body });
        announceQueued(action);
        return { ok: true, queued: true, message: "Saved on this phone. It will be sent when you are back online." } as unknown as T;
      }
      throw new AdminError("You are offline. Connect to the internet and try again.");
    }
    throw new AdminError("The server did not answer. Try again in a moment.");
  }
  const data = response.data;
  if (isServerBehind(response.status, data?.message)) throw new AdminError(SERVER_BEHIND_MESSAGE);
  if (!data) throw new AdminError("The server sent an empty answer. Try again.");
  if (response.status === 401 || response.status === 403) throw new AdminError(data.message ?? "This account does not have admin access.");
  return data;
}

/** Plain-language text for a database refusal. */
export function refusal(error: { message?: string; code?: string } | null): string {
  const message = error?.message ?? "";
  // "permission denied for table x" is a missing database grant, not the person's role.
  if (/permission denied for (table|view|relation|sequence|function|schema)/i.test(message)) return "This part of the database is not open to staff yet (a setup problem, not your role). The nightly self-check repairs it; tell the owner if it lasts.";
  if (/forbidden|permission|not allowed|denied|42501/i.test(message) || error?.code === "42501") return "Your role does not allow this.";
  if (/stale|changed|not found|no rows/i.test(message)) return "This item changed meanwhile. Pull down to refresh.";
  return "That did not save. Check your connection and try again.";
}

export async function staffRpc<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const queueable = QUEUEABLE_RPCS.has(name);
  if (queueable && !onlineManager.isOnline()) {
    useOfflineQueue.getState().add({ kind: "rpc", name, args });
    announceQueued(name);
    return null as T;
  }
  let result;
  try {
    result = await supabase().rpc(name, args);
  } catch (error) {
    result = { data: null, error: { message: error instanceof Error ? error.message : "Network request failed" } };
  }
  const { data, error } = result;
  if (error && queueable && isNetworkFailure(error)) {
    useOfflineQueue.getState().add({ kind: "rpc", name, args });
    announceQueued(name);
    return null as T;
  }
  if (error) throw new AdminError(refusal(error));
  return data as T;
}

// Queued website actions are replayed through the same route.
registerActionSender(async (item) => {
  try {
    const response = await siteRequest<ActionResult>("/api/mobile/admin", { method: "POST", body: { ...item.args, action: item.name }, accessToken: await accessToken(), timeoutMs: 25_000, source: `admin:${item.name}:queued` });
    if (response.data?.ok) return "sent";
    return { refused: response.data?.message ?? "refused" };
  } catch (error) {
    if (error instanceof AppError && (error.kind === "offline" || error.kind === "timeout")) return "network";
    return { refused: "refused" };
  }
});

export async function staffRows<T>(query: PromiseLike<{ data: T[] | null; error: { message?: string; code?: string } | null }>): Promise<T[]> {
  const { data, error } = await query;
  if (error) throw new AdminError(refusal(error));
  return data ?? [];
}

export function adminErrorText(error: unknown): string {
  return error instanceof AdminError ? error.message : "Something went wrong. Try again.";
}
