import { create } from "zustand";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";

/**
 * Guest-first auth (master prompt Part 3.3 / Part 12): the app opens without
 * an account; `session` is null for guests and protected actions hand off to
 * auth preserving intent. Sessions rest in SecureStore (see lib/supabase.ts).
 */
type AuthStore = {
  ready: boolean;
  session: Session | null;
  /** Route a guest was trying to reach; restored after sign-in. */
  pendingIntent: string | null;
  init: () => Promise<void>;
  signOut: () => Promise<void>;
  setPendingIntent: (intent: string) => void;
  consumePendingIntent: () => string | null;
};

export const useAuth = create<AuthStore>((set, get) => ({
  ready: false,
  session: null,
  pendingIntent: null,
  init: async () => {
    const db = supabase();
    const { data } = await db.auth.getSession();
    set({ session: data.session ?? null, ready: true });
    db.auth.onAuthStateChange((_event, session) => {
      set({ session, ready: true });
    });
  },
  signOut: async () => {
    await supabase().auth.signOut();
    set({ session: null });
  },
  setPendingIntent: (intent) => set({ pendingIntent: intent }),
  consumePendingIntent: () => {
    const intent = get().pendingIntent;
    if (intent) set({ pendingIntent: null });
    return intent;
  },
}));

export function memberEmail(session: Session | null): string | null {
  return session?.user?.email ?? null;
}
