/**
 * Notification opt-in state: the modal's visibility, the person's topic
 * choices and whether we already asked (persisted, so the prompt never nags).
 */
import * as SecureStore from "expo-secure-store";
import { create } from "zustand";
import type { PushTopics } from "./service";

const KEY = "epelawa.push.v1";

type Saved = { asked: boolean; enabled: boolean; topics: PushTopics; snoozedUntil: number };

type NotificationStore = Saved & {
  loaded: boolean;
  modalVisible: boolean;
  load: () => Promise<void>;
  save: (patch: Partial<Saved>) => Promise<void>;
  openModal: () => void;
  closeModal: () => void;
};

const DEFAULTS: Saved = { asked: false, enabled: false, topics: { news: true, radio: false }, snoozedUntil: 0 };

export const useNotificationStore = create<NotificationStore>((set, get) => ({
  ...DEFAULTS,
  loaded: false,
  modalVisible: false,
  load: async () => {
    try {
      const raw = await SecureStore.getItemAsync(KEY);
      const parsed = raw ? (JSON.parse(raw) as Partial<Saved>) : {};
      set({ ...DEFAULTS, ...parsed, topics: { ...DEFAULTS.topics, ...(parsed.topics ?? {}) }, loaded: true });
    } catch {
      set({ loaded: true });
    }
  },
  save: async (patch) => {
    const next: Saved = {
      asked: patch.asked ?? get().asked,
      enabled: patch.enabled ?? get().enabled,
      topics: patch.topics ?? get().topics,
      snoozedUntil: patch.snoozedUntil ?? get().snoozedUntil,
    };
    set(next);
    await SecureStore.setItemAsync(KEY, JSON.stringify(next)).catch(() => undefined);
  },
  openModal: () => set({ modalVisible: true }),
  closeModal: () => set({ modalVisible: false }),
}));
