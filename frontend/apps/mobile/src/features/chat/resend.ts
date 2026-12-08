/**
 * Messages that reached a phone before it was set up for encrypted chats.
 *
 * End-to-end encryption seals each message for the phones that exist when it
 * is sent, so a phone set up (or approved) later gets nothing it can open. The
 * server can't help (it never sees the text), so the phones sort it out:
 *
 * 1. The new phone shows "Waiting for this message" and asks once
 *    (`chat_envelope_request`), only for messages it can't read.
 * 2. The sender's phone, the next time it's open, picks up the requests
 *    (`chat_envelope_requests_pending`), seals its saved copy again for just
 *    those phones and hands them over (`chat_envelope_fulfil`).
 * 3. The server tells the chat ("edit"), the waiting bubble refreshes and the
 *    message appears — no vanishing, no error text.
 *
 * Load stays tiny: asking is once per message per phone (remembered on the
 * phone), checking for requests is at most once a minute while the app is in
 * use, and each check is a single small query.
 */
import { readJson, writeJson } from "../../lib/storage";
import { envelopeFulfil, envelopeRequest, envelopeRequestsPending, type EnvelopeAsk } from "./api";
import { cachedDeviceId, encryptFor } from "./crypto/e2ee";
import { cachedPreview } from "./engine";
import { groupAsks, idsToAsk, RESEND_ASK_AGAIN_MS } from "./rules";

export { groupAsks, idsToAsk } from "./rules";

const ASKED_FILE = "chat-envelope-asked.v1";
const ASK_AGAIN_MS = RESEND_ASK_AGAIN_MS;
const CHECK_EVERY_MS = 60 * 1000;

let asked: Record<string, number> | null = null;
let lastCheck = 0;
let checking: Promise<number> | null = null;

async function askedMap(): Promise<Record<string, number>> {
  if (!asked) {
    const saved = await readJson<Record<string, number>>(ASKED_FILE, {});
    const now = Date.now();
    // Keep the file small: old entries go.
    asked = Object.fromEntries(Object.entries(saved && typeof saved === "object" ? saved : {}).filter(([, at]) => typeof at === "number" && now - at < 7 * ASK_AGAIN_MS));
  }
  return asked;
}


/** This phone can't read these messages: ask their senders' phones to send them again. */
export async function askForMissing(messageIds: string[]): Promise<void> {
  if (!messageIds.length) return;
  const device = await cachedDeviceId();
  if (device == null) return;
  const history = await askedMap();
  const ids = idsToAsk(messageIds, history);
  if (!ids.length) return;
  const now = Date.now();
  for (const id of ids) history[id] = now;
  void writeJson(ASKED_FILE, history);
  await envelopeRequest(ids, device).catch((error) => {
    // Not approved yet (or offline): try again next time.
    for (const id of ids) delete history[id];
    void writeJson(ASKED_FILE, history);
    throw error;
  });
}


/**
 * Answer what other phones are waiting for (messages this phone sent).
 * Returns how many messages were re-sent.
 */
export function answerRequests(userId: string, force = false): Promise<number> {
  if (checking) return checking;
  if (!force && Date.now() - lastCheck < CHECK_EVERY_MS) return Promise.resolve(0);
  lastCheck = Date.now();
  checking = (async () => {
    const device = await cachedDeviceId();
    if (device == null) return 0;
    const asks = await envelopeRequestsPending(device).catch(() => [] as EnvelopeAsk[]);
    let sent = 0;
    for (const group of groupAsks(asks).slice(0, 40)) {
      // Only this phone's saved copy can be sealed again; without it the request just waits.
      const content = await cachedPreview(group.conversationId, group.messageId);
      if (!content) continue;
      try {
        const envelopes = await encryptFor(userId, [], content, group.targets);
        if (envelopes.length) {
          await envelopeFulfil(group.messageId, envelopes);
          sent += 1;
        }
      } catch {
        // Offline or not approved: the next check tries again.
      }
    }
    return sent;
  })().finally(() => { checking = null; });
  return checking;
}

/** Sign-out: forget what this phone asked for. */
export function clearResendState(): void {
  asked = {};
  lastCheck = 0;
  void writeJson(ASKED_FILE, {});
}
