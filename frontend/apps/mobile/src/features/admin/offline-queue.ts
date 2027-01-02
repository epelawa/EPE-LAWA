/** Offline decisions are bound to their staff account and saved before success.
 * Only never-attempted decisions send automatically. A response loss or process
 * interruption leaves a visible, owner-only review item, not a replayable write. */
import { create } from "zustand";
import { onlineManager } from "@tanstack/react-query";
import { supabase } from "../../lib/supabase";
import { withDeadline } from "../../lib/with-timeout";
import { showToast } from "../../components/ui/dialog";
import { AdminOfflineQueue, type QueueInput, type QueuedItem, type QueueOutcome } from "./offline-queue-core";
import { readAdminQueue, writeAdminQueue } from "./offline-queue-storage";
export { QUEUEABLE_ACTIONS, QUEUEABLE_RPCS, QUEUE_MAX_AGE_MS, cleanQueue, queueReviewTarget, sendableFor, uncertainFor } from "./offline-queue-core";
export type { QueuedItem } from "./offline-queue-core";

type Sender = (item: QueuedItem) => Promise<QueueOutcome>;
type QueueStore = {
  loaded: boolean;
  items: QueuedItem[];
  flushing: boolean;
  error: string | null;
  lastConfirmedAt: number | null;
  load: () => Promise<void>;
  add: (item: QueueInput) => Promise<boolean>;
  flush: () => Promise<void>;
  acknowledge: (id: string) => Promise<boolean>;
  checkReceipt: (id: string) => Promise<void>;
};
async function sessionUserId(): Promise<string | null> {
  try {
    const { data } = await withDeadline(supabase().auth.getSession(), 5000, "Staff session check");
    return data.session?.user.id ?? null;
  } catch { return null; }
}
let actionSender: Sender | null = null;
export function registerActionSender(sender: Sender): void { actionSender = sender; }
export function isNetworkFailure(error: { message?: string; code?: string } | null | undefined): boolean {
  return /network|fetch|timed? ?out|aborted|load failed/i.test(error?.message ?? "");
}
export const queueChangeLabel: Record<string, string> = {
  staff_chat_report_resolve: "chat report", comment_staff_delete: "comment removal",
  staff_decide_appeal: "appeal decision", staff_decide_business_claim: "business claim",
  business_review_moderate: "business review", business_review_decide: "business listing",
  staff_resolve_correction: "story correction", map_correction_decide: "map suggestion",
  staff_support_update: "help request change", admin_member_message: "member message",
  "support.reply": "help request reply",
};
const notify = (message: string) => showToast(message, { icon: "alert-circle-outline", durationMs: 6000 });
function failure() {
  const message = "Offline changes could not be saved or checked. No automatic retry was made. Check storage and review pending changes.";
  useOfflineQueue.setState({ error: message });
  notify(message);
}
const queue = new AdminOfflineQueue({
  read: readAdminQueue,
  write: writeAdminQueue,
  owner: sessionUserId,
  online: () => onlineManager.isOnline(),
  changed: (items, loaded, flushing, lastConfirmedAt) => useOfflineQueue.setState({ items, loaded, flushing, lastConfirmedAt, error: null }),
  notice: notify,
  send: async (item) => {
    // Recheck immediately before dispatch; another member's token never replays it.
    if ((await sessionUserId()) !== item.owner) return "not-dispatched";
    if (item.kind === "action") {
      if (!actionSender) return "not-dispatched";
      return withDeadline(actionSender(item), 30_000, "Queued staff action");
    }
    try {
      const { data, error } = await withDeadline(Promise.resolve(supabase().rpc("staff_queue_execute", { p_operation_id: item.id, p_name: item.name, p_arguments: item.args })), 25_000, "Queued staff decision");
      if (!error) return data?.ok === true ? "sent" : "network";
      // A deployment without the new RPC has not dispatched this operation. Do
      // not fall back to an unreceipted write or discard the saved decision.
      if (["PGRST202", "42883"].includes(error.code ?? "")) {
        notify("The server is not ready for saved decisions. Your change stays on this phone until the server is updated.");
        return "not-dispatched";
      }
      // Transport/provider failures can follow a committed write. Keep uncertainty.
      if (isNetworkFailure(error) || !error.code || !/^(22|23|28|42|P0)/.test(error.code)) return "network";
      return { refused: "refused" };
    } catch { return "network"; }
  },
});
export const useOfflineQueue = create<QueueStore>(() => ({
  loaded: false, items: [], flushing: false, error: null, lastConfirmedAt: null,
  load: async () => { try { await queue.load(); } catch { failure(); } },
  add: async (item) => {
    try {
      const added = await queue.add(item);
      if (added && onlineManager.isOnline()) void useOfflineQueue.getState().flush();
      return added;
    } catch { failure(); return false; }
  },
  flush: async () => { try { await queue.flush(); } catch { failure(); } },
  acknowledge: async (id) => { try { return await queue.acknowledge(id); } catch { failure(); return false; } },
  checkReceipt: async (id) => {
    try {
      const owner = await sessionUserId();
      const item = useOfflineQueue.getState().items.find((entry) => entry.id === id && entry.owner === owner && entry.state === "uncertain");
      if (!item) return;
      const { data, error } = await withDeadline(Promise.resolve(supabase().rpc("staff_queue_receipt", { p_operation_id: id })), 10_000, "Saved decision receipt");
      if (error) throw new Error("Receipt unavailable");
      if ((await sessionUserId()) !== owner) return;
      notify(data?.found === true && data.name === item.name && typeof data.completedAt === "string"
        ? "The server confirms this saved operation completed. Refresh its record to check the current state; the reminder stays until you dismiss it. An email delivery is not confirmed by this receipt."
        : "No matching server receipt was found. This does not prove the change failed: older or in-flight work may have no receipt. Check the affected record; nothing was resent.");
    } catch { notify("The receipt could not be checked. Nothing was resent or dismissed. Check the affected record before making another change."); }
  },
}));
export function announceQueued(name: string): void {
  // Keep the durable-queue notice after a screen's legacy success toast.
  setTimeout(() => showToast(`Your ${queueChangeLabel[name] ?? "change"} is saved on this phone. Only a change with no previous send attempt is sent automatically.`, { icon: "cloud-offline-outline", durationMs: 5000 }), 120);
}
let wired = false;
export function wireOfflineQueue(): void {
  if (wired) return;
  wired = true;
  void useOfflineQueue.getState().load().then(() => useOfflineQueue.getState().flush());
  onlineManager.subscribe((online) => { if (online) void useOfflineQueue.getState().flush(); });
  supabase().auth.onAuthStateChange((event) => {
    if (event === "SIGNED_IN" && onlineManager.isOnline()) void useOfflineQueue.getState().flush();
  });
}
