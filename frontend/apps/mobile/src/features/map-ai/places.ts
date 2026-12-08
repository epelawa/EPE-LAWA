/**
 * Map AI's saved places (starred from a pin) and recent destinations, kept
 * only on this phone. Names and the point the answer already showed — never
 * the phone's own position or a location history.
 */
import { create } from "zustand";
import { readJson, writeJson } from "../../lib/storage";
import { addRecent, sanitizePlaces, toggleSaved, type PlaceRef } from "./map-tools";

const FILE = "map-ai-places.v1";

type Store = {
  saved: PlaceRef[];
  recent: PlaceRef[];
  loaded: boolean;
  load: () => Promise<void>;
  toggle: (place: PlaceRef) => boolean;
  remember: (place: PlaceRef) => void;
  clearRecent: () => void;
};

const persist = (saved: PlaceRef[], recent: PlaceRef[]) => void writeJson(FILE, { saved, recent });

export const useMapPlaces = create<Store>((set, get) => ({
  saved: [],
  recent: [],
  loaded: false,
  load: async () => {
    if (get().loaded) return;
    const data = await readJson<{ saved?: unknown; recent?: unknown }>(FILE, {});
    set({ saved: sanitizePlaces(data.saved, 20), recent: sanitizePlaces(data.recent, 6), loaded: true });
  },
  /** Returns true when the place is now saved. */
  toggle: (place) => {
    const saved = toggleSaved(get().saved, place);
    set({ saved });
    persist(saved, get().recent);
    return saved.length > 0 && saved.some((p) => p.label.toLowerCase() === place.label.toLowerCase());
  },
  remember: (place) => {
    const recent = addRecent(get().recent, place);
    set({ recent });
    persist(get().saved, recent);
  },
  clearRecent: () => {
    set({ recent: [] });
    persist(get().saved, []);
  },
}));
