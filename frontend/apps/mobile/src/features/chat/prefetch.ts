/**
 * Offline chats, the Telegram way: shortly after launch (and at most every 10
 * minutes), the newest messages of your top chats are fetched in the
 * background and kept in the sealed on-phone vault (snapshot.ts). Chats then
 * open instantly and are readable offline even if you never opened them on
 * this phone, and encrypted ones are already opened (their previews too).
 *
 * Light on the server: a handful of small page reads, only chats with
 * something new, never on mobile data with Data Saver, never on low battery.
 */
import type { InboxRow } from "./api";
import { fetchPage } from "./api";
import { cachedDeviceId } from "./crypto/e2ee";
import { resolveMessages } from "./engine";
import { readSnapshot, saveSnapshot } from "./snapshot";
import { connectionSnapshot } from "../../lib/connection";
import { usePrefs } from "../library/prefs";
import { shouldSaveBattery } from "../../lib/battery";
import { withDeadline } from "../../lib/with-timeout";
import { activeChat } from "./active-chat";
import { chatsToPrefetch } from "./rules";

export { chatsToPrefetch } from "./rules";

/** Top chats kept fresh on the phone in the background (a small page read each, only when something is new). */
export const PREFETCH_CHATS = 10;
const EVERY_MS = 10 * 60 * 1000;
let lastRun = 0;
let running = false;


export async function prefetchChats(userId: string, rows: InboxRow[]): Promise<number> {
  if (running || Date.now() - lastRun < EVERY_MS) return 0;
  if (connectionSnapshot().status !== "online") return 0;
  const prefs = usePrefs.getState();
  if ((prefs.cellular && (prefs.dataSaver || prefs.saverOnMobileData)) || shouldSaveBattery()) return 0;
  running = true;
  lastRun = Date.now();
  try {
    const top = rows.slice(0, PREFETCH_CHATS * 2);
    const kept = new Set<string>();
    for (const row of top) {
      const snap = await readSnapshot(row.id).catch(() => null);
      // Kept and already holding the newest message: nothing to do.
      if (snap?.messages.length && (!row.last || snap.messages.some((m) => m.id === row.last!.id))) kept.add(row.id);
    }
    const device = await cachedDeviceId();
    let done = 0;
    for (const row of chatsToPrefetch(top, kept, PREFETCH_CHATS)) {
      if (row.id === activeChat()) continue; // The open chat keeps itself up to date.
      if (row.e2ee && device == null) continue;
      try {
        const page = await withDeadline(fetchPage(row.id, row.e2ee ? device : null), 12_000, "chat_prefetch");
        const messages = await resolveMessages(userId, { id: row.id, e2ee: row.e2ee }, page.slice(0, 40));
        const previous = await readSnapshot(row.id).catch(() => null);
        saveSnapshot(row.id, previous?.info ?? null, messages);
        done += 1;
      } catch {
        // Offline or slow: the next run tries again.
      }
    }
    return done;
  } finally {
    running = false;
  }
}
