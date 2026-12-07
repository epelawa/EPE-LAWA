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
 *
 * Every entry is bound to the staff account that made it (`owner`, the signed-in
 * user id at the moment it was queued). It is only ever sent while that same
 * account is signed in, so on a shared phone a second staff member can never
 * dispatch the first person's reply or decision under their own name; the audit
 * trail always names the person who actually decided. Entries for another
 * account wait (and are not shown) until their owner signs in again, and every
 * entry lapses after 24 hours. The old file format had no owner: those entries
 * are discarded, never replayed.
 */
import { create } from "zustand";
import { onlineManager } from "@tanstack/react-query";
import { readJson, removeJson, writeJson } from "../../lib/storage";
import { supabase } from "../../lib/supabase";
import { showToast } from "../../components/ui/dialog";

const FILE = "admin-offline-queue.v2";
/** Version 1 stored no owner; its entries are discarded unsent. */
const LEGACY_FILE = "admin-offline-queue.v1";
const MAX_ITEMS = 200;
/** A decision older than this is too stale to send without a fresh look. */
export const QUEUE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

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
  | { id: string; at: number; owner: string; kind: "rpc"; name: string; args: Record<string, unknown> }
  | { id: string; at: number; owner: string; kind: "action"; name: string; args: Record<string, unknown> };

type Sender = (item: QueuedItem) => Promise<"sent" | "network" | { refused: string }>;

type QueueStore = {
  loaded: boolean;
  items: QueuedItem[];
  flushing: boolean;
  load: () => Promise<void>;
  /** False when nobody is signed in (nothing is queued without an owner). */
  add: (item: Omit<QueuedItem, "id" | "at" | "owner">) => Promise<boolean>;
  flush: () => Promise<void>;
};

/** The account the next request would be sent as (the live session, not a cached profile). */
async function sessionUserId(): Promise<string | null> {
  try {
    const { data } = await supabase().auth.getSession();
    return data.session?.user.id ?? null;
  } catch {
    return null;
  }
}

/** Entries that may be sent (or shown) for this account: its own, still fresh. */
export function sendableFor(items: QueuedItem[], userId: string | null, now = Date.now()): QueuedItem[] {
  if (!userId) return [];
  return items.filter((item) => item.owner === userId && now - item.at <= QUEUE_MAX_AGE_MS);
}

/** Drops entries without a valid owner or past the age limit. */
export function cleanQueue(value: unknown, now = Date.now()): QueuedItem[] {
  if (!Array.isArray(value)) return [];
  return (value as QueuedItem[])
    .filter((item) => item && typeof item.owner === "string" && /^[0-9a-f-]{36}$/i.test(item.owner) && typeof item.at === "number" && now - item.at <= QUEUE_MAX_AGE_MS)
    .slice(-MAX_ITEMS);
}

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
  // Last check right before the request: still the account that made the change.
  if ((await sessionUserId()) !== item.owner) return "network";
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
    const saved = cleanQueue(await readJson<unknown>(FILE, []));
    // Unowned entries from the old format are never replayed.
    const legacy = await readJson<unknown[]>(LEGACY_FILE, []);
    if (Array.isArray(legacy) && legacy.length) {
      removeJson(LEGACY_FILE);
      setTimeout(() => showToast(`${legacy.length} offline admin change${legacy.length === 1 ? "" : "s"} from an older version ${legacy.length === 1 ? "was" : "were"} not sent. Please make ${legacy.length === 1 ? "it" : "them"} again.`, { icon: "alert-circle-outline", durationMs: 6000 }), 1500);
    }
    set({ loaded: true, items: saved });
    void writeJson(FILE, saved);
    if (onlineManager.isOnline()) void get().flush();
  },
  add: async (item) => {
    const owner = await sessionUserId();
    if (!owner) return false;
    const next = [...get().items, { ...item, owner, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, at: Date.now() } as QueuedItem].slice(-MAX_ITEMS);
    set({ items: next });
    await writeJson(FILE, next);
    return true;
  },
  flush: async () => {
    if (get().flushing || !get().items.length) return;
    set({ flushing: true });
    let sent = 0;
    const refused: string[] = [];
    let expired = 0;
    let squareChanged = false;
    const drop = async (id: string) => {
      const rest = get().items.filter((entry) => entry.id !== id);
      set({ items: rest });
      await writeJson(FILE, rest);
    };
    try {
      for (;;) {
        // Re-read the signed-in account before every send: if someone else signs in
        // mid-way, the rest waits for its owner.
        const userId = await sessionUserId();
        if (!userId) break;
        const stale = get().items.find((entry) => entry.owner === userId && Date.now() - entry.at > QUEUE_MAX_AGE_MS);
        if (stale) {
          expired += 1;
          await drop(stale.id);
          continue;
        }
        const item = sendableFor(get().items, userId)[0];
        if (!item) break;
        const outcome = item.kind === "rpc" ? await sendRpc(item) : actionSender ? await actionSender(item) : "network";
        if (outcome === "network") break;
        if (outcome === "sent") {
          sent += 1;
          if (item.name === "forum_report_resolve" && item.args.p_action !== "dismiss") squareChanged = true;
        }
        else refused.push(plain[item.name] ?? "change");
        await drop(item.id);
      }
    } finally {
      set({ flushing: false });
    }
    if (expired) showToast(`${expired} offline change${expired === 1 ? " was" : "s were"} older than a day and not sent. Please check and make ${expired === 1 ? "it" : "them"} again.`, { icon: "alert-circle-outline", durationMs: 6000 });
    // A queued hide or restore changed the public Square: ask the website to rebuild its cached pages.
    if (squareChanged && actionSender) void actionSender({ id: "forum-refresh", at: Date.now(), owner: "", kind: "action", name: "forum.refresh", args: {} }).catch(() => undefined);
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
  // When the owner of waiting entries signs back in, send theirs (never anyone else's).
  supabase().auth.onAuthStateChange((event) => {
    if (event === "SIGNED_IN" && onlineManager.isOnline()) void useOfflineQueue.getState().flush();
  });
}
