/** On-device Map AI history + preferences (auto-location, read answers aloud). */
import { create } from "zustand";
import { readJson, writeJson } from "../../lib/storage";
import { sanitizeConversations, upsertConversation, type ChatMessage, type Conversation } from "./history-core";

const HISTORY_FILE = "map-ai-history.v1";
/** Preferences only — never a location. */
const PREFS_FILE = "map-ai-prefs.v1";

type Prefs = { autoLocation: boolean; speakAnswers: boolean };

type Store = Prefs & {
  conversations: Conversation[];
  loaded: boolean;
  load: () => Promise<void>;
  save: (id: string, messages: ChatMessage[]) => void;
  remove: (id: string) => void;
  clear: () => void;
  setPref: <K extends keyof Prefs>(key: K, value: Prefs[K]) => void;
};

let timer: ReturnType<typeof setTimeout> | null = null;
const persistHistory = (list: Conversation[]) => {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void writeJson(HISTORY_FILE, list), 400);
};

export const useMapAiHistory = create<Store>((set, get) => ({
  conversations: [],
  autoLocation: false,
  speakAnswers: false,
  loaded: false,
  load: async () => {
    if (get().loaded) return;
    const [history, prefs] = await Promise.all([readJson<unknown>(HISTORY_FILE, []), readJson<Partial<Prefs>>(PREFS_FILE, {})]);
    set({ conversations: sanitizeConversations(history), autoLocation: prefs.autoLocation === true, speakAnswers: prefs.speakAnswers === true, loaded: true });
  },
  save: (id, messages) => {
    const conversations = upsertConversation(get().conversations, id, messages);
    set({ conversations });
    persistHistory(conversations);
  },
  remove: (id) => {
    const conversations = get().conversations.filter((c) => c.id !== id);
    set({ conversations });
    persistHistory(conversations);
  },
  clear: () => {
    set({ conversations: [] });
    persistHistory([]);
  },
  setPref: (key, value) => {
    set({ [key]: value } as Partial<Store>);
    const prefs: Prefs = { autoLocation: get().autoLocation, speakAnswers: get().speakAnswers };
    void writeJson(PREFS_FILE, prefs);
  },
}));
