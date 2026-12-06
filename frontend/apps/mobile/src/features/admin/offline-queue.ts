/**
 * Offline admin actions.
 *
 * Decisions made in admin mode with no internet (hide a post, decide an appeal,
 * approve a business, reply to a help request…) are kept on this phone and sent
 * in order as soon as the phone is back online. Nothing is lost if the app is
 * closed meanwhile: the list is saved in the app's private storage.
 *
 * Only safe, one-off decisions are queued. Reading lists, going live, alerts to
 * everyone and the danger zone always need a live connection.
 *
 * When a queued change is refused later (someone else already decided, or the
 * role changed), it is dropped and the person is told which one and why.
 */
import { create } from "zustand";
import { onlineManager } from "@tanstack/react-query";
import { readJson, writeJson } from "../../lib/storage";
import { supabase } from "../../lib/supabase";
import { showToast } from "../../components/ui/dialog";

const FILE = "admin-offline-queue.v1";
const MAX_ITEMS = 200;

/** Write calls that are safe to send later. */
export const QUEUEABLE_RPCS = new Set([
  "forum_report_resolve",
  "comment_staff_delete",
  "staff_decide_appeal",
  "staff_decide_business_claim",
  "business_review_moderate",
  "business_review_decide",
  "staff_resolve_correction",
  "map_correction_decide",
  "staff_support_update",
  "admin_member_message",
]);
export const QUEUEABLE_ACTIONS = new Set(["support.reply"]);

export type QueuedItem =
  | { id: string; at: number; kind: "rpc"; name: string; args: Record<string, unknown> }
  | { id: string; at: number; kind: "action"; name: string; args: Record<string, unknown> };

type Sender = (item: QueuedItem) => Promise<"sent" | "network" | { refused: string }>;

type QueueStore = {
  loaded: boolean;
  items: QueuedItem[];
  flushing: boolean;
  load: () => Promise<void>;
  add: (item: Omit<QueuedItem, "id" | "at">) => void;
  flush: () => Promise<void>;
};

let actionSender: Sender | null = null;

/** api.ts registers how website actions are sent (avoids an import cycle). */
export function registerActionSender(sender: Sender): void {
  actionSender = sender;
}

/** Network trouble rather than a refusal from the database. */
export function isNetworkFailure(error: { message?: string; code?: string } | null | undefined): boolean {
  const message = error?.message ?? "";
  return /network request failed|failed to fetch|network error|timed? ?out|aborted|load failed/i.test(message) || (!error?.code && /TypeError/.test(message));
}

const plain: Record<string, string> = {
  forum_report_resolve: "Village Square report",
  comment_staff_delete: "comment removal",
  staff_decide_appeal: "appeal decision",
  staff_decide_business_claim: "business claim",
  business_review_moderate: "business review",
  business_review_decide: "business listing",
  staff_resolve_correction: "story correction",
  map_correction_decide: "map suggestion",
  staff_support_update: "help request change",
  admin_member_message: "member message",
  "support.reply": "help request reply",
};

async function sendRpc(item: QueuedItem): Promise<"sent" | "network" | { refused: string }> {
  try {
    const { error } = await supabase().rpc(item.name, item.args);
    if (!error) return "sent";
    return isNetworkFailure(error) ? "network" : { refused: error.message ?? "refused" };
  } catch {
    return "network";
  }
}

export const useOfflineQueue = create<QueueStore>((set, get) => ({
  loaded: false,
  items: [],
  flushing: false,
  load: async () => {
    if (get().loaded) return;
    const saved = await readJson<QueuedItem[]>(FILE, []);
    set({ loaded: true, items: Array.isArray(saved) ? saved.slice(0, MAX_ITEMS) : [] });
    if (onlineManager.isOnline()) void get().flush();
  },
  add: (item) => {
    const next = [...get().items, { ...item, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, at: Date.now() } as QueuedItem].slice(-MAX_ITEMS);
    set({ items: next });
    void writeJson(FILE, next);
  },
  flush: async () => {
    if (get().flushing || !get().items.length) return;
    set({ flushing: true });
    let sent = 0;
    const refused: string[] = [];
    let squareChanged = false;
    try {
      while (get().items.length) {
        const item = get().items[0]!;
        const outcome = item.kind === "rpc" ? await sendRpc(item) : actionSender ? await actionSender(item) : "network";
        if (outcome === "network") break;
        if (outcome === "sent") {
          sent += 1;
          if (item.name === "forum_report_resolve" && item.args.p_action !== "dismiss") squareChanged = true;
        }
        else refused.push(plain[item.name] ?? "change");
        const rest = get().items.slice(1);
        set({ items: rest });
        await writeJson(FILE, rest);
      }
    } finally {
      set({ flushing: false });
    }
    // A queued hide or restore changed the public Square: ask the website to rebuild its cached pages.
    if (squareChanged && actionSender) void actionSender({ id: "forum-refresh", at: Date.now(), kind: "action", name: "forum.refresh", args: {} }).catch(() => undefined);
    if (refused.length) {
      showToast(`${refused.length} offline change${refused.length === 1 ? "" : "s"} could not be saved (${refused.join(", ")}). Someone may have decided it already.`, { icon: "alert-circle-outline", durationMs: 6000 });
    } else if (sent) {
      showToast(`Back online: ${sent} change${sent === 1 ? "" : "s"} you made offline ${sent === 1 ? "was" : "were"} sent.`, { icon: "cloud-done-outline", durationMs: 3500 });
    }
  },
}));

/** Tell the person their change is safe; shown just after the screen's own message. */
export function announceQueued(name: string): void {
  setTimeout(() => {
    showToast(`No internet. Your ${plain[name] ?? "change"} is saved on this phone and will be sent when you are back online.`, { icon: "cloud-offline-outline", durationMs: 4500 });
  }, 120);
}

let wired = false;
/** Start once at launch: load the saved list and send it whenever the phone comes back online. */
export function wireOfflineQueue(): void {
  if (wired) return;
  wired = true;
  void useOfflineQueue.getState().load();
  onlineManager.subscribe((online) => {
    if (online) void useOfflineQueue.getState().flush();
  });
}
