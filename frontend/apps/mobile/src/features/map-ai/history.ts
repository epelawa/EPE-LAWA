/** On-device Map AI history + preferences (auto-location, read answers aloud). */
import { create } from "zustand";
import { readJson, writeJson } from "../../lib/storage";
import { sanitizeConversations, upsertConversation, type ChatMessage, type Conversation } from "./history-core";

const HISTORY_FILE = "map-ai-history.v1";
/** Preferences only — never a location. */
const PREFS_FILE = "map-ai-prefs.v2";
/** v1 had auto-location off by default; only "read answers aloud" carries over. */
const OLD_PREFS_FILE = "map-ai-prefs.v1";

/**
 * autoLocation: find the phone's position on open and before each question (on by default).
 * locationAsked: the one-time permission request has been shown.
 * mapLayer: the map style the person picked last (light, streets or satellite).
 */
type MapLayerPref = "light" | "streets" | "satellite";
type Prefs = { autoLocation: boolean; speakAnswers: boolean; locationAsked: boolean; mapLayer: MapLayerPref };
const LAYERS: readonly MapLayerPref[] = ["light", "streets", "satellite"];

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
  autoLocation: true,
  speakAnswers: false,
  locationAsked: false,
  mapLayer: "light",
  loaded: false,
  load: async () => {
    if (get().loaded) return;
    const [history, saved, old] = await Promise.all([readJson<unknown>(HISTORY_FILE, []), readJson<Partial<Prefs> | null>(PREFS_FILE, null), readJson<Partial<Prefs>>(OLD_PREFS_FILE, {})]);
    const prefs = saved ?? { speakAnswers: old.speakAnswers };
    set({ conversations: sanitizeConversations(history), autoLocation: prefs.autoLocation !== false, speakAnswers: prefs.speakAnswers === true, locationAsked: prefs.locationAsked === true, mapLayer: LAYERS.includes(prefs.mapLayer as MapLayerPref) ? (prefs.mapLayer as MapLayerPref) : "light", loaded: true });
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
    const prefs: Prefs = { autoLocation: get().autoLocation, speakAnswers: get().speakAnswers, locationAsked: get().locationAsked, mapLayer: get().mapLayer };
    void writeJson(PREFS_FILE, prefs);
  },
}));
