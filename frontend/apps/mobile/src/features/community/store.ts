/**
 * On-device Village Square state: saved (bookmarked) discussions and unsent
 * reply drafts per thread. Stored in the app's private files — never synced,
 * so it costs the server nothing.
 */
import { create } from "zustand";
import { readJson, writeJson } from "../../lib/storage";

const FILE = "square.v1";
const MAX_SAVED = 100;
const MAX_DRAFTS = 30;

type Persisted = { saved: string[]; drafts: Record<string, string> };

type SquareStore = Persisted & {
  hydrated: boolean;
  hydrate: () => Promise<void>;
  toggleSaved: (threadId: string) => boolean;
  setDraft: (threadId: string, text: string) => void;
};

let writeTimer: ReturnType<typeof setTimeout> | null = null;
function persist(state: Persisted) {
  if (writeTimer) clearTimeout(writeTimer);
  writeTimer = setTimeout(() => void writeJson(FILE, { saved: state.saved, drafts: state.drafts }), 500);
}

export const useSquareStore = create<SquareStore>((set, get) => ({
  saved: [],
  drafts: {},
  hydrated: false,
  hydrate: async () => {
    if (get().hydrated) return;
    const data = await readJson<Partial<Persisted>>(FILE, {});
    const saved = Array.isArray(data.saved) ? data.saved.filter((id): id is string => typeof id === "string").slice(0, MAX_SAVED) : [];
    const drafts = data.drafts && typeof data.drafts === "object" ? Object.fromEntries(Object.entries(data.drafts).filter(([, v]) => typeof v === "string")) : {};
    set({ saved, drafts, hydrated: true });
  },
  toggleSaved: (threadId) => {
    const has = get().saved.includes(threadId);
    const saved = has ? get().saved.filter((id) => id !== threadId) : [threadId, ...get().saved].slice(0, MAX_SAVED);
    set({ saved });
    persist({ ...get(), saved });
    return !has;
  },
  setDraft: (threadId, text) => {
    const drafts = { ...get().drafts };
    if (text.trim()) drafts[threadId] = text;
    else delete drafts[threadId];
    const keys = Object.keys(drafts);
    if (keys.length > MAX_DRAFTS) for (const key of keys.slice(0, keys.length - MAX_DRAFTS)) delete drafts[key];
    set({ drafts });
    persist({ ...get(), drafts });
  },
}));
