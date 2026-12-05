/**
 * Admin mode switch.
 *
 * Admins sign in like everyone else and land on the normal member app. If their
 * account has admin access, Account shows a "Switch to admin" row and a toggle
 * "Open in admin mode" (off by default: the member side comes first). The choice
 * is kept on this phone only.
 *
 * Access is checked with the database's own has_capability('admin.access'); the
 * same check guards every admin screen and every server action, so hiding the
 * switch is a convenience, never the protection.
 */
import { create } from "zustand";
import { readJson, writeJson } from "../../lib/storage";
import { supabase } from "../../lib/supabase";

const FILE = "admin-mode.v1";

/** Capabilities the app's admin sections are gated on (same map as the website's navigation). */
export const ADMIN_CAPABILITIES = ["admin.access", "article.publish", "moderation.review", "article.review", "business.review", "map.review", "staff.manage"] as const;
export type AdminCapability = (typeof ADMIN_CAPABILITIES)[number];
export type Capabilities = Partial<Record<AdminCapability, boolean>>;

type Saved = { startInAdmin: boolean };

type AdminModeStore = {
  loaded: boolean;
  /** Who the capabilities belong to; a different signed-in member re-checks. */
  userId: string | null;
  access: "unknown" | "yes" | "no";
  capabilities: Capabilities;
  startInAdmin: boolean;
  load: () => Promise<void>;
  check: (userId: string | null) => Promise<boolean>;
  setStartInAdmin: (on: boolean) => void;
  reset: () => void;
};

let inFlight: Promise<boolean> | null = null;

export const useAdminMode = create<AdminModeStore>((set, get) => ({
  loaded: false,
  userId: null,
  access: "unknown",
  capabilities: {},
  startInAdmin: false,
  load: async () => {
    if (get().loaded) return;
    const saved = await readJson<Partial<Saved>>(FILE, {});
    set({ loaded: true, startInAdmin: saved?.startInAdmin === true });
  },
  check: async (userId) => {
    if (!userId) {
      set({ userId: null, access: "no", capabilities: {} });
      return false;
    }
    if (get().userId === userId && get().access !== "unknown") return get().access === "yes";
    if (inFlight) return await inFlight;
    inFlight = (async () => {
      try {
        const db = supabase();
        const answers = await Promise.all(ADMIN_CAPABILITIES.map((capability) => db.rpc("has_capability", { p_capability: capability })));
        const capabilities: Capabilities = {};
        ADMIN_CAPABILITIES.forEach((capability, index) => {
          capabilities[capability] = !answers[index].error && answers[index].data === true;
        });
        const allowed = capabilities["admin.access"] === true;
        set({ userId, access: allowed ? "yes" : "no", capabilities });
        return allowed;
      } catch {
        // Offline or a database hiccup: stay "unknown" so the next look tries again.
        set({ userId, access: "unknown" });
        return false;
      } finally {
        inFlight = null;
      }
    })();
    return await inFlight;
  },
  setStartInAdmin: (on) => {
    set({ startInAdmin: on });
    void writeJson(FILE, { startInAdmin: on } satisfies Saved);
  },
  reset: () => set({ userId: null, access: "unknown", capabilities: {} }),
}));

export function can(capabilities: Capabilities, capability: AdminCapability): boolean {
  return capabilities["admin.access"] === true && capabilities[capability] === true;
}
