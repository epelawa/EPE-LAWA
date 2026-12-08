/** The emoji you use most recently, first in the emoji panel (kept on this phone only). */
import { create } from "zustand";
import { readJson, writeJson } from "../../lib/storage";
import { pushRecent, RECENT_MAX } from "./rules";

const FILE = "recent-emoji.v1";
export { RECENT_MAX } from "./rules";

export { pushRecent } from "./rules";

type RecentStore = { recent: string[]; loaded: boolean; load: () => Promise<void>; use: (emoji: string) => void };

export const useRecentEmoji = create<RecentStore>((set, get) => ({
  recent: [],
  loaded: false,
  load: async () => {
    if (get().loaded) return;
    const saved = await readJson<string[]>(FILE, []);
    set({ loaded: true, recent: Array.isArray(saved) ? saved.filter((e) => typeof e === "string" && e.length <= 16).slice(0, RECENT_MAX) : [] });
  },
  use: (emoji) => {
    // Never overwrite the saved list with a half-loaded one.
    void get().load().then(() => {
      const next = pushRecent(get().recent, emoji);
      set({ recent: next });
      void writeJson(FILE, next);
    });
  },
}));
