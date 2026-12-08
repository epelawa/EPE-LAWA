/**
 * Pointing tour state. Screens mark the parts a tip can point at with
 * useTourTarget(id); the overlay (CoachTour) measures them when their step
 * comes up. The app tour shows once ever on this install (marked as seen the
 * moment it starts, like the notifications popup) and can be replayed from Me.
 */
import { useEffect, useRef, type ComponentRef } from "react";
import type { View } from "react-native";
import { create } from "zustand";
import { readJson, writeJson } from "../../lib/storage";
import { TOUR_VERSION, TOURS, type Rect, type TourId } from "./steps";

const FILE = "tours";
type Measure = () => Promise<Rect | null>;
const measurers = new Map<string, Measure>();

export function measureTarget(id: string): Promise<Rect | null> {
  const measure = measurers.get(id);
  return measure ? measure().catch(() => null) : Promise.resolve(null);
}

export function hasTarget(id: string): boolean {
  return measurers.has(id);
}

/**
 * Marks a view as something the tour can point at. Spread the result on a View
 * (or Animated.View): `<View {...useTourTarget("home.bell")}>`.
 */
export function useTourTarget(id: string) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => {
    const measure: Measure = () =>
      new Promise((resolve) => {
        const node = ref.current;
        if (!node || typeof node.measureInWindow !== "function") return resolve(null);
        node.measureInWindow((x: number, y: number, width: number, height: number) => resolve(width > 0 && height > 0 ? { x, y, width, height } : null));
      });
    measurers.set(id, measure);
    return () => {
      if (measurers.get(id) === measure) measurers.delete(id);
    };
  }, [id]);
  return { ref, collapsable: false } as const;
}

type Saved = Partial<Record<TourId, number>>;

type TourStore = {
  loaded: boolean;
  seen: Saved;
  /** dir: which way the person last moved (Back looks for the previous step that can be shown). */
  active: { tour: TourId; index: number; dir: 1 | -1 } | null;
  load: () => Promise<void>;
  /** Starts a tour; without `force` only when this version of it was never shown here. */
  start: (tour: TourId, options?: { force?: boolean }) => boolean;
  next: () => void;
  back: () => void;
  end: () => void;
};

export const useTour = create<TourStore>((set, get) => ({
  loaded: false,
  seen: {},
  active: null,
  load: async () => {
    if (get().loaded) return;
    const seen = await readJson<Saved>(FILE, {});
    set({ seen: seen && typeof seen === "object" ? seen : {}, loaded: true });
  },
  start: (tour, { force = false } = {}) => {
    const { seen, active } = get();
    if (active) return false;
    if (!force && (seen[tour] ?? 0) >= TOUR_VERSION[tour]) return false;
    const nextSeen = { ...seen, [tour]: TOUR_VERSION[tour] };
    set({ seen: nextSeen, active: { tour, index: 0, dir: 1 } });
    void writeJson(FILE, nextSeen);
    return true;
  },
  next: () => {
    const { active } = get();
    if (!active) return;
    const index = active.index + 1;
    set({ active: index < TOURS[active.tour].length ? { tour: active.tour, index, dir: 1 } : null });
  },
  back: () => {
    const { active } = get();
    if (!active || active.index <= 0) return;
    set({ active: { tour: active.tour, index: active.index - 1, dir: -1 } });
  },
  end: () => set({ active: null }),
}));
