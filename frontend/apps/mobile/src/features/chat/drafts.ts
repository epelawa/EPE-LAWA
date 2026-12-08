/**
 * Unsent text per chat: leave a chat half-typed and it's still there when you
 * come back (also after a restart). Kept in the same encrypted on-phone vault as
 * the chat keys, so signing out removes every draft with it.
 */
import { AppState } from "react-native";
import { readSealed, writeSealed } from "./crypto/vault";

const DOC = "chat-drafts";
const MAX_DRAFT = 4000;
const SAVE_DELAY_MS = 600;

let drafts: Record<string, string> | null = null;
let loading: Promise<Record<string, string>> | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

function load(): Promise<Record<string, string>> {
  if (drafts) return Promise.resolve(drafts);
  if (!loading) {
    loading = readSealed<Record<string, string>>(DOC, {}).then(
      (value) => {
        drafts = { ...(value && typeof value === "object" ? value : {}), ...(drafts ?? {}) };
        loading = null;
        return drafts;
      },
      () => {
        loading = null;
        drafts = drafts ?? {};
        return drafts;
      },
    );
  }
  return loading;
}

function flush(): void {
  if (!timer || !drafts) return;
  clearTimeout(timer);
  timer = null;
  void writeSealed(DOC, drafts).catch(() => undefined);
}

// Leaving the app (for example to copy something) writes the draft at once: Android may
// close EPE LAWA in the background before the short typing delay has passed.
AppState.addEventListener("change", (state) => {
  if (state !== "active") flush();
});

export async function readDraft(conversationId: string): Promise<string> {
  const all = await load();
  return all[conversationId] ?? "";
}

/** Every unsent draft (chat id → text), for the "Draft:" line in the Square list. */
export async function readAllDrafts(): Promise<Record<string, string>> {
  return { ...(await load()) };
}

export function saveDraft(conversationId: string, text: string): void {
  void load().then((all) => {
    const clean = text.slice(0, MAX_DRAFT);
    if (clean.trim()) all[conversationId] = clean;
    else delete all[conversationId];
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void writeSealed(DOC, all).catch(() => undefined);
    }, SAVE_DELAY_MS);
  });
}

/** Sign-out: the sealed file goes with the vault; this clears what's in memory. */
export function clearDrafts(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  drafts = null;
  loading = null;
}
