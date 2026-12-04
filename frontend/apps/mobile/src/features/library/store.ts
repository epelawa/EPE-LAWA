/**
 * The reader's own library, kept only on this phone: saved stories, recently
 * read stories and the reading text size. Nothing here is uploaded; signing
 * out or deleting the account clears it (see clearLibrary).
 */
import { create } from "zustand";
import { readJson, removeJson, writeJson } from "../../lib/storage";

export type LibraryStory = {
  slug: string;
  title: string;
  summary?: string | null;
  cover_url?: string | null;
  cover_alt?: string | null;
  category_label?: string | null;
  published_at: string | null;
  /** When it was saved or last opened (ms). */
  at: number;
};

export const TEXT_SCALES = [0.9, 1, 1.15, 1.3] as const;
const MAX_SAVED = 200;
const MAX_RECENT = 30;
const FILE = "library.v1";

type Saved = { saved: LibraryStory[]; recent: LibraryStory[]; textScale: number };

type LibraryStore = Saved & {
  loaded: boolean;
  load: () => Promise<void>;
  isSaved: (slug: string) => boolean;
  /** Returns the new saved state. */
  toggleSaved: (story: Omit<LibraryStory, "at">) => boolean;
  removeSaved: (slug: string) => void;
  markRead: (story: Omit<LibraryStory, "at">) => void;
  clearRecent: () => void;
  cycleTextScale: () => number;
  setTextScale: (scale: number) => void;
};

const DEFAULTS: Saved = { saved: [], recent: [], textScale: 1 };

function clean(story: Omit<LibraryStory, "at">, at: number): LibraryStory {
  return {
    slug: story.slug,
    title: story.title,
    summary: story.summary ?? null,
    cover_url: story.cover_url ?? null,
    cover_alt: story.cover_alt ?? null,
    category_label: story.category_label ?? null,
    published_at: story.published_at ?? null,
    at,
  };
}

export const useLibrary = create<LibraryStore>((set, get) => {
  const persist = () => {
    const { saved, recent, textScale } = get();
    void writeJson(FILE, { saved, recent, textScale });
  };
  return {
    ...DEFAULTS,
    loaded: false,
    load: async () => {
      if (get().loaded) return;
      const stored = await readJson<Partial<Saved>>(FILE, {});
      set({
        saved: Array.isArray(stored.saved) ? stored.saved.slice(0, MAX_SAVED) : [],
        recent: Array.isArray(stored.recent) ? stored.recent.slice(0, MAX_RECENT) : [],
        textScale: TEXT_SCALES.includes(stored.textScale as (typeof TEXT_SCALES)[number]) ? (stored.textScale as number) : 1,
        loaded: true,
      });
    },
    isSaved: (slug) => get().saved.some((s) => s.slug === slug),
    toggleSaved: (story) => {
      const exists = get().isSaved(story.slug);
      set({ saved: exists ? get().saved.filter((s) => s.slug !== story.slug) : [clean(story, Date.now()), ...get().saved].slice(0, MAX_SAVED) });
      persist();
      return !exists;
    },
    removeSaved: (slug) => {
      set({ saved: get().saved.filter((s) => s.slug !== slug) });
      persist();
    },
    markRead: (story) => {
      set({ recent: [clean(story, Date.now()), ...get().recent.filter((s) => s.slug !== story.slug)].slice(0, MAX_RECENT) });
      persist();
    },
    clearRecent: () => {
      set({ recent: [] });
      persist();
    },
    cycleTextScale: () => {
      const index = TEXT_SCALES.indexOf(get().textScale as (typeof TEXT_SCALES)[number]);
      const next = TEXT_SCALES[(index + 1) % TEXT_SCALES.length] ?? 1;
      set({ textScale: next });
      persist();
      return next;
    },
    setTextScale: (scale) => {
      set({ textScale: scale });
      persist();
    },
  };
});

/** Forget everything on this phone (used when an account is deleted). */
export function clearLibrary(): void {
  useLibrary.setState({ ...DEFAULTS, loaded: true });
  removeJson(FILE);
}

export function textScaleLabel(scale: number): string {
  if (scale < 1) return "Small";
  if (scale === 1) return "Default";
  if (scale < 1.2) return "Large";
  return "Extra large";
}
