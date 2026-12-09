/**
 * Swipe navigation preferences and conflict locks (Me > Settings > Gestures).
 *
 * - `sections`: swipe left/right between the main sections (Home ... Me).
 * - `subTabs`: swipe between tabs and chips inside a section.
 * - `haptics`: a light tick when a swipe snaps to a new page.
 *
 * Saved per device (members and staff alike). Swiping between sections is ON
 * by default; swiping between tabs inside a section is off (taps only). Both
 * can be changed in Me → Navigation and gestures. A choice the member made
 * themselves (saved in the v3 file) is always kept.
 * Older files: v2 (when section swipes were off by default) carries over the
 * tabs and haptics choices, so every phone gets section swipes back once;
 * v1 carries over only haptics.
 *
 * Locks: anything that owns horizontal gestures (map, carousels, full-screen
 * viewers, Live, video, seek bars, row swipe actions, an active journey) takes a
 * named lock while active; the section pager is disabled while any lock is held.
 */
import { useEffect } from "react";
import { create } from "zustand";
import { readJson, writeJson } from "../../lib/storage";
import { haptic } from "../../lib/haptics";

const FILE = "gesture-prefs.v3";
const LEGACY_FILES = ["gesture-prefs.v2", "gesture-prefs.v1"] as const;

export type GesturePrefs = { sections: boolean; subTabs: boolean; haptics: boolean };
export const GESTURE_DEFAULTS: GesturePrefs = { sections: true, subTabs: false, haptics: true };

type Navigator = (direction: -1 | 1) => boolean;

type GestureStore = GesturePrefs & {
  loaded: boolean;
  /** Reason -> count of holders. */
  locks: Record<string, number>;
  navigator: Navigator | null;
  load: () => Promise<void>;
  set: (key: keyof GesturePrefs, value: boolean) => void;
  lock: (reason: string) => void;
  unlock: (reason: string) => void;
  setNavigator: (navigator: Navigator | null) => void;
};

export const useGestures = create<GestureStore>((set, get) => ({
  ...GESTURE_DEFAULTS,
  loaded: false,
  locks: {},
  navigator: null,
  load: async () => {
    if (get().loaded) return;
    let saved = await readJson<Partial<GesturePrefs> | null>(FILE, null);
    if (!saved) {
      const v2 = await readJson<Partial<GesturePrefs> | null>(LEGACY_FILES[0], null);
      const v1 = v2 ? null : await readJson<Partial<GesturePrefs>>(LEGACY_FILES[1], {});
      const legacy = v2 ?? v1 ?? {};
      saved = {
        ...(typeof legacy.haptics === "boolean" ? { haptics: legacy.haptics } : {}),
        ...(v2 && typeof v2.subTabs === "boolean" ? { subTabs: v2.subTabs } : {}),
      };
    }
    set({
      loaded: true,
      sections: typeof saved.sections === "boolean" ? saved.sections : GESTURE_DEFAULTS.sections,
      subTabs: typeof saved.subTabs === "boolean" ? saved.subTabs : GESTURE_DEFAULTS.subTabs,
      haptics: typeof saved.haptics === "boolean" ? saved.haptics : GESTURE_DEFAULTS.haptics,
    });
  },
  set: (key, value) => {
    set({ [key]: value } as Partial<GesturePrefs>);
    const { sections, subTabs, haptics } = get();
    void writeJson(FILE, { sections, subTabs, haptics });
  },
  lock: (reason) => set((state) => ({ locks: { ...state.locks, [reason]: (state.locks[reason] ?? 0) + 1 } })),
  unlock: (reason) =>
    set((state) => {
      const next = { ...state.locks };
      const count = (next[reason] ?? 0) - 1;
      if (count > 0) next[reason] = count;
      else delete next[reason];
      return { locks: next };
    }),
  setNavigator: (navigator) => set({ navigator }),
}));

/** No lock held: the section pager may follow the finger. */
export function sectionSwipeFree(locks: Record<string, number>): boolean {
  return Object.keys(locks).length === 0;
}

/** Hold a named lock while `active` (e.g. a full-screen viewer is open, a journey runs). */
export function useSectionSwipeLock(reason: string, active = true): void {
  useEffect(() => {
    if (!active) return;
    const store = useGestures.getState();
    store.lock(reason);
    return () => useGestures.getState().unlock(reason);
  }, [reason, active]);
}

let railTimer: ReturnType<typeof setTimeout> | null = null;
/**
 * Touch handlers for a horizontal list inside a section (carousels, chip rails,
 * galleries): while the finger is on it, the list owns the gesture. Auto-releases
 * after 4 s in case an end event is lost.
 */
export function railTouch(active: boolean): void {
  const store = useGestures.getState();
  if (railTimer) {
    clearTimeout(railTimer);
    railTimer = null;
  }
  if (active) {
    if (!store.locks.rail) store.lock("rail");
    railTimer = setTimeout(() => {
      if (useGestures.getState().locks.rail) useGestures.getState().unlock("rail");
    }, 4000);
  } else if (store.locks.rail) {
    store.unlock("rail");
  }
}

/** Props for a horizontal ScrollView / FlatList so it keeps its own swipes. */
export function useSectionSwipeGuard() {
  return {
    onTouchStart: () => railTouch(true),
    onTouchEnd: () => railTouch(false),
    onTouchCancel: () => railTouch(false),
    onScrollBeginDrag: () => railTouch(true),
    onMomentumScrollEnd: () => railTouch(false),
    onScrollEndDrag: () => setTimeout(() => railTouch(false), 250),
  };
}

/** The snap tick (respects Settings > Gestures > Haptic feedback). */
export function swipeSnapHaptic(): void {
  if (useGestures.getState().haptics) haptic.select();
}

/** Continue to the previous/next main section (sub-tab swipe past the first/last tab). */
export function goToNeighbourSection(direction: -1 | 1): boolean {
  const { navigator, sections } = useGestures.getState();
  if (!sections || !navigator) return false;
  return navigator(direction);
}
