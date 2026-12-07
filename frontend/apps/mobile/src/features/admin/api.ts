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
import { useStepUp } from "./step-up";
import { deviceName } from "../notifications/service";
import { QUEUEABLE_ACTIONS, QUEUEABLE_RPCS, announceQueued, isNetworkFailure, registerActionSender, useOfflineQueue } from "./offline-queue";

export class AdminError extends Error {}

/** The access token plus this staff member's admin step-up token (if any). */
async function sessionTokens(): Promise<{ access: string; stepUp: string | null; userId: string }> {
  const { data } = await supabase().auth.getSession();
  const session = data.session;
  if (!session?.access_token) throw new AdminError("Sign in again to use admin mode.");
  await useStepUp.getState().load();
  return { access: session.access_token, stepUp: useStepUp.getState().tokenFor(session.user.id), userId: session.user.id };
}

/** Thrown when the server wants the staff member to confirm it's them again. */
export class StepUpRequired extends AdminError {}

/**
 * Sent with every admin request so the server knows this build shows the
 * "Confirm it's you" panel. Builds without it (made before step-up) are told to
 * update instead of being asked to confirm something they cannot show.
 */
const STEP_UP_CLIENT = 1;

/** Confirm the password (or a fresh sign-in, with no password) to open admin mode for 12 hours. */
export async function confirmStepUp(password?: string): Promise<void> {
  const { access, userId } = await sessionTokens();
  let response;
  try {
    response = await siteRequest<ActionResult>("/api/mobile/admin", { method: "POST", body: { action: "admin.step-up", password: password || undefined, device: deviceName(), stepUpClient: STEP_UP_CLIENT }, accessToken: access, timeoutMs: 20_000, source: "admin:step-up" });
  } catch (error) {
    if (error instanceof AppError && error.kind === "offline") throw new AdminError("You are offline. Connect to the internet to open admin mode.");
    throw new AdminError("The server did not answer. Try again in a moment.");
  }
  const data = response.data;
  if (data?.ok && typeof data.stepUp === "string" && typeof data.expiresAt === "string") {
    await useStepUp.getState().save({ userId, token: data.stepUp, expiresAt: data.expiresAt });
    return;
  }
  if (isServerBehind(response.status, data?.message)) throw new AdminError(SERVER_BEHIND_MESSAGE);
  throw new StepUpRequired(data?.message ?? "Enter your password to open admin mode.");
}

/** Sign-out / leaving admin: end the step-up on the server too (best effort). */
export async function endStepUp(): Promise<void> {
  const saved = useStepUp.getState().saved;
  await useStepUp.getState().clear();
  if (!saved) return;
  try {
    const { data } = await supabase().auth.getSession();
    if (data.session?.access_token) await siteRequest("/api/mobile/admin", { method: "POST", body: { action: "admin.step-down", stepUp: saved.token }, accessToken: data.session.access_token, timeoutMs: 8_000, source: "admin:step-down" });
  } catch {
    // The token also stops working when the sign-in session ends.
  }
}

export type ActionResult = { ok: boolean; message?: string; status?: string } & Record<string, unknown>;

export async function adminAction<T extends ActionResult = ActionResult>(action: string, body: Record<string, unknown> = {}, timeoutMs = 25_000): Promise<T> {
  // Offline: safe decisions are kept on the phone and sent later.
  if (QUEUEABLE_ACTIONS.has(action) && !onlineManager.isOnline()) {
    if (!(await useOfflineQueue.getState().add({ kind: "action", name: action, args: body }))) throw new AdminError("Sign in again to use admin mode.");
    announceQueued(action);
    return { ok: true, queued: true, message: "Saved on this phone. It will be sent when you are back online." } as unknown as T;
  }
  let response;
  try {
    const tokens = await sessionTokens();
    response = await siteRequest<T>("/api/mobile/admin", { method: "POST", body: { ...body, action, stepUp: tokens.stepUp ?? undefined, stepUpClient: STEP_UP_CLIENT }, accessToken: tokens.access, timeoutMs, source: `admin:${action}` });
  } catch (error) {
    if (error instanceof AdminError) throw error;
    if (error instanceof AppError && error.kind === "offline") {
      if (QUEUEABLE_ACTIONS.has(action) && (await useOfflineQueue.getState().add({ kind: "action", name: action, args: body }))) {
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
  if (data.stepUpRequired === true) {
    // Expired, ended, or too old for the danger zone: ask again (AdminGate shows the confirm panel).
    await useStepUp.getState().clear();
    throw new StepUpRequired(data.message ?? "Confirm it's you to use admin mode.");
  }
  if (response.status === 401 || response.status === 403) throw new AdminError(data.message ?? "This account does not have admin access.");
  return data;
}

/** Plain-language text for a database refusal. */
/** Named refusals raised by the listings, Itan, support and alert functions. */
const NAMED_REFUSALS: Record<string, string> = {
  owner_not_viewed: "Open the owner details first. Approval stays locked until someone has checked who sent the listing.",
  payment_not_paid: "Payment is not marked Paid yet. Record the payment first, or ask a Super admin to override with a reason.",
  override_needs_super_admin: "Only a Super admin can approve without the checks.",
  reason_required: "Write a reason of at least 5 characters.",
  use_review_or_adjust: "Use Approve / Pause / Extend for that change.",
  invalid_amount: "Enter an amount above zero.",
  order_not_found: "This order no longer exists. Pull down to refresh.",
  business_not_found: "This listing no longer exists.",
  renewal_pending: "A renewal is already waiting for payment.",
  invalid_adjustment: "That change does not fit this listing's current state (pause only live listings, resume only paused ones; hours must be above zero).",
  invalid_whatsapp: "Enter the WhatsApp number with digits only, like 2348031234567.",
  invalid_bank: "Fill in the bank name, account name and a 10-digit account number.",
  unknown_setting: "That setting does not exist.",
  setting_too_long: "That text is too long.",
  super_admin_only: "Only a Super admin can change this.",
  order_not_activatable: "This order cannot go live in its current state.",
  // Chat moderation (staff_chat_*).
  invalid: "Check the details and write a reason of at least 3 characters.",
  not_allowed: "That can't be done to the General Group, a private chat or Saved Messages.",
  not_found: "This chat or report no longer exists. Pull down to refresh.",
  photo_not_found: "That photo no longer exists. Pull down to refresh.",
  invalid_start: "Choose a start time in the future.",
  device_not_found: "That device is no longer signed in.",
};

export function refusal(error: { message?: string; code?: string } | null): string {
  const message = error?.message ?? "";
  if (NAMED_REFUSALS[message.trim()]) return NAMED_REFUSALS[message.trim()]!;
  // "permission denied for table x" is a missing database grant, not the person's role.
  if (/permission denied for (table|view|relation|sequence|function|schema)/i.test(message)) return "This part of the database is not open to staff yet (a setup problem, not your role). The nightly self-check repairs it; tell the owner if it lasts.";
  if (/forbidden|permission|not allowed|denied|42501/i.test(message) || error?.code === "42501") return "Your role does not allow this.";
  if (/stale|changed|not found|no rows/i.test(message)) return "This item changed meanwhile. Pull down to refresh.";
  return "That did not save. Check your connection and try again.";
}

export async function staffRpc<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const queueable = QUEUEABLE_RPCS.has(name);
  if (queueable && !onlineManager.isOnline()) {
    if (!(await useOfflineQueue.getState().add({ kind: "rpc", name, args }))) throw new AdminError("Sign in again to use admin mode.");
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
  if (error && queueable && isNetworkFailure(error) && (await useOfflineQueue.getState().add({ kind: "rpc", name, args }))) {
    announceQueued(name);
    return null as T;
  }
  if (error) throw new AdminError(refusal(error));
  return data as T;
}

// Queued website actions are replayed through the same route.
registerActionSender(async (item) => {
  try {
    // A queued change is only ever sent with the token of the staff member who made it.
    const { data } = await supabase().auth.getSession();
    const session = data.session;
    if (!session || (item.owner && session.user.id !== item.owner)) return "network";
    await useStepUp.getState().load();
    const stepUp = useStepUp.getState().tokenFor(session.user.id);
    if (!stepUp) return "network";
    const response = await siteRequest<ActionResult>("/api/mobile/admin", { method: "POST", body: { ...item.args, action: item.name, stepUp, stepUpClient: STEP_UP_CLIENT }, accessToken: session.access_token, timeoutMs: 25_000, source: `admin:${item.name}:queued` });
    if (response.data?.ok) return "sent";
    if (response.data?.stepUpRequired === true) {
      // Admin mode timed out while offline: keep the change until it is confirmed again.
      await useStepUp.getState().clear();
      return "network";
    }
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
  // The step-up ran out: the admin screen swaps to the "Confirm it's you" panel by itself.
  if (error instanceof StepUpRequired) return "Admin mode timed out. Enter your password to carry on.";
  return error instanceof AdminError ? error.message : "Something went wrong. Try again.";
}
