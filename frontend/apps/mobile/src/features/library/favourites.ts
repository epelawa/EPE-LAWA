/**
 * Favourite businesses, kept on this phone (works offline, no account needed).
 * The heart on a business page adds or removes it; Settings → Account →
 * Favourite businesses lists them.
 */
import { create } from "zustand";
import { readJson, writeJson } from "../../lib/storage";

const FILE = "favourite-businesses.v1";
const MAX = 200;

export type FavouriteBusiness = { slug: string; name: string; category: string | null; area: string | null; logoKey: string | null; at: number };

type Store = {
  loaded: boolean;
  items: FavouriteBusiness[];
  load: () => Promise<void>;
  toggle: (business: Omit<FavouriteBusiness, "at">) => boolean;
  remove: (slug: string) => void;
};

export const useFavourites = create<Store>((set, get) => ({
  loaded: false,
  items: [],
  load: async () => {
    if (get().loaded) return;
    const saved = await readJson<FavouriteBusiness[]>(FILE, []);
    const items = (Array.isArray(saved) ? saved : []).filter((f) => f && typeof f.slug === "string" && typeof f.name === "string").slice(0, MAX);
    set({ loaded: true, items });
  },
  toggle: (business) => {
    const exists = get().items.some((f) => f.slug === business.slug);
    const items = exists ? get().items.filter((f) => f.slug !== business.slug) : [{ ...business, at: Date.now() }, ...get().items].slice(0, MAX);
    set({ items });
    void writeJson(FILE, items);
    return !exists;
  },
  remove: (slug) => {
    const items = get().items.filter((f) => f.slug !== slug);
    set({ items });
    void writeJson(FILE, items);
  },
}));

export function useIsFavourite(slug: string | undefined): boolean {
  return useFavourites((s) => Boolean(slug && s.items.some((f) => f.slug === slug)));
}
