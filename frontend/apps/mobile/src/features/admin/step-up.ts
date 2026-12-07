/**
 * Admin mode step-up. The website issues a short-lived token after the staff member
 * confirms their password (or right after a fresh sign-in); every admin request
 * carries it. It is kept in the device keystore, tied to the staff member, ends
 * after 12 hours or at sign-out, and is never shown or logged.
 */
import * as SecureStore from "expo-secure-store";
import { create } from "zustand";

const KEY = "epelawa.admin-step-up.v1";

type Saved = { userId: string; token: string; expiresAt: string };

type StepUpStore = {
  saved: Saved | null;
  loaded: boolean;
  load: () => Promise<void>;
  tokenFor: (userId: string | null) => string | null;
  save: (saved: Saved) => Promise<void>;
  clear: () => Promise<void>;
};

function valid(saved: Saved | null, userId: string | null): saved is Saved {
  return Boolean(saved && userId && saved.userId === userId && Date.parse(saved.expiresAt) > Date.now() + 30_000);
}

export const useStepUp = create<StepUpStore>((set, get) => ({
  saved: null,
  loaded: false,
  load: async () => {
    if (get().loaded) return;
    try {
      const raw = await SecureStore.getItemAsync(KEY);
      const parsed = raw ? (JSON.parse(raw) as Saved) : null;
      set({ saved: parsed && typeof parsed.token === "string" ? parsed : null, loaded: true });
    } catch {
      set({ saved: null, loaded: true });
    }
  },
  tokenFor: (userId) => {
    const saved = get().saved;
    return valid(saved, userId) ? saved.token : null;
  },
  save: async (saved) => {
    set({ saved, loaded: true });
    await SecureStore.setItemAsync(KEY, JSON.stringify(saved)).catch(() => undefined);
  },
  clear: async () => {
    set({ saved: null });
    await SecureStore.deleteItemAsync(KEY).catch(() => undefined);
  },
}));

export function hasStepUp(userId: string | null): boolean {
  return useStepUp.getState().tokenFor(userId) !== null;
}
