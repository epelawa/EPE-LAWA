/**
 * Launch state shared across the app. `splashDone` turns true once, when the
 * animated splash has fully finished and faded away (set by the root layout).
 * Anything that must never appear over the splash, such as What's New, waits for it.
 */
import { create } from "zustand";

type LaunchStore = {
  splashDone: boolean;
  /** What's New is on screen: the one-time tour waits for it, so the two never stack. */
  whatsNewOpen: boolean;
  finishSplash: () => void;
  setWhatsNewOpen: (open: boolean) => void;
};

export const useLaunch = create<LaunchStore>((set) => ({
  splashDone: false,
  whatsNewOpen: false,
  finishSplash: () => set({ splashDone: true }),
  setWhatsNewOpen: (whatsNewOpen) => set({ whatsNewOpen }),
}));
