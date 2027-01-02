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
import { managedTourSteps, TOURS, TOUR_VERSION, type ManagedTourInput, type Rect, type TourId, type TourStep } from "./steps";
import { canResumeTour, clampTourIndex, normalizeTourProgress, type TourProgressMap, type TourProgressStatus } from "./progress";

const FILE = "tours";
const PROGRESS_FILE = "tour-progress";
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
export type ManagedTourState = "started" | "completed" | "skipped";
export type ActiveTour = {
  tour: TourId | `managed:${string}`;
  index: number;
  dir: 1 | -1;
  steps?: TourStep[];
  version?: number;
  onState?: (state: ManagedTourState) => void;
};

type TourStore = {
  loaded: boolean;
  seen: Saved;
  progress: TourProgressMap;
  active: ActiveTour | null;
  load: () => Promise<void>;
  start: (tour: TourId, options?: { force?: boolean }) => boolean;
  startManaged: (input: ManagedTourInput, onState?: (state: ManagedTourState) => void) => boolean;
  goTo: (index: number, dir?: 1 | -1) => void;
  next: () => void;
  back: () => void;
  skip: () => void;
  complete: () => void;
  end: (reason?: "skipped" | "interrupted") => void;
  replay: (tour: TourId) => boolean;
};

export const useTour = create<TourStore>((set, get) => {
  const stepsFor = (active: ActiveTour): TourStep[] => active.steps ?? (active.tour === "app" ? TOURS.app : []);
  const writeProgress = (progress: TourProgressMap) => {
    void writeJson(PROGRESS_FILE, progress);
  };
  const updateProgress = (tour: TourId, index: number, status: TourProgressStatus) => {
    const next = {
      ...get().progress,
      [tour]: { version: TOUR_VERSION[tour], index, status, updatedAt: new Date().toISOString() },
    };
    set({ progress: next });
    writeProgress(next);
  };
  const finish = (status: "completed" | "skipped", index?: number) => {
    const active = get().active;
    if (!active) return;
    if (active.tour !== "app") {
      set({ active: null });
      active.onState?.(status);
      return;
    }
    const next = {
      ...get().progress,
      [active.tour]: {
        version: TOUR_VERSION[active.tour],
        index: index ?? active.index,
        status,
        updatedAt: new Date().toISOString(),
      },
    };
    set({ active: null, progress: next });
    writeProgress(next);
  };

  return {
    loaded: false,
    seen: {},
    progress: {},
    active: null,
    load: async () => {
      if (get().loaded) return;
      const [seenValue, progressValue] = await Promise.all([
        readJson<Saved>(FILE, {}),
        readJson<unknown>(PROGRESS_FILE, null),
      ]).catch(() => [{}, null] as const);
      const seen: Saved = {};
      if (seenValue && typeof seenValue === "object" && !Array.isArray(seenValue)) {
        for (const [key, value] of Object.entries(seenValue)) {
          if (key in TOURS && typeof value === "number") seen[key as TourId] = value;
        }
      }
      set({ seen, progress: normalizeTourProgress(progressValue), loaded: true });
    },
    start: (tour, { force = false } = {}) => {
      const { seen, active, progress } = get();
      if (active) return false;
      if (!force && canResumeTour(progress, tour)) {
        set({ active: { tour, index: clampTourIndex(tour, progress[tour]!.index), dir: 1 } });
        return true;
      }
      const saved = progress[tour];
      if (!force && ((saved?.version === TOUR_VERSION[tour] && saved.status !== "in_progress") || (seen[tour] ?? 0) >= TOUR_VERSION[tour])) return false;
      const nextSeen = { ...seen, [tour]: TOUR_VERSION[tour] };
      const nextProgress = {
        ...progress,
        [tour]: { version: TOUR_VERSION[tour], index: 0, status: "in_progress" as const, updatedAt: new Date().toISOString() },
      };
      set({ seen: nextSeen, progress: nextProgress, active: { tour, index: 0, dir: 1 } });
      void writeJson(FILE, nextSeen);
      writeProgress(nextProgress);
      return true;
    },
    startManaged: (input, onState) => {
      if (get().active) return false;
      const steps = managedTourSteps(input);
      if (!steps.length) return false;
      const active: ActiveTour = {
        tour: `managed:${input.id}` as `managed:${string}`,
        index: 0,
        dir: 1,
        steps,
        version: input.revision,
        onState,
      };
      set({ active });
      onState?.("started");
      return true;
    },
    goTo: (index, dir = 1) => {
      const active = get().active;
      if (!active) return;
      const steps = stepsFor(active);
      if (!steps.length) {
        get().end();
        return;
      }
      const nextIndex = active.tour === "app"
        ? clampTourIndex(active.tour, index)
        : Math.max(0, Math.min(Math.trunc(index) || 0, steps.length - 1));
      set({ active: { ...active, index: nextIndex, dir } });
      if (active.tour === "app") updateProgress(active.tour, nextIndex, "in_progress");
    },
    next: () => {
      const active = get().active;
      if (!active) return;
      const index = active.index + 1;
      if (index >= stepsFor(active).length) get().complete();
      else get().goTo(index, 1);
    },
    back: () => {
      const active = get().active;
      if (!active || active.index <= 0) return;
      get().goTo(active.index - 1, -1);
    },
    skip: () => finish("skipped"),
    complete: () => {
      const active = get().active;
      if (active) finish("completed", stepsFor(active).length - 1);
    },
    end: (reason = "skipped") => {
      const active = get().active;
      if (!active) return;
      if (reason === "interrupted") {
        if (active.tour === "app") updateProgress(active.tour, active.index, "in_progress");
        else active.onState?.("started");
        set({ active: null });
        return;
      }
      finish("skipped");
    },
    replay: (tour) => get().start(tour, { force: true }),
  };
});
