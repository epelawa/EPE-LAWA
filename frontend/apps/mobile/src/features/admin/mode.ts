/**
 * Admin mode switch.
 *
 * Admins sign in like everyone else and land on the normal member app. If their
 * account has admin access, Account shows a "Switch to admin" row and a toggle
 * "Open in admin mode" (off by default: the member side comes first). The choice
 * is kept on this phone only.
 *
 * Access is checked with the database's own staff_my_capabilities(): the
 * owner and Super admins get everything; an Editor, Support or Business admin
 * gets a dashboard with only their sections. The same checks guard every admin
 * screen and every server action, so hiding a section is a convenience, never
 * the protection.
 *
 * A "no" is not kept for long: when the owner makes a member staff, the
 * Account screen asks again each time it opens (and when the app comes back to
 * the foreground), so the admin rows appear without signing out.
 */
import { create } from "zustand";
import { readJson, writeJson } from "../../lib/storage";
import { supabase } from "../../lib/supabase";

const FILE = "admin-mode.v1";

/** Capabilities the app's admin sections are gated on (same map as the website's navigation). */
export const ADMIN_CAPABILITIES = [
  "admin.access", "article.create", "article.publish", "article.review", "article.unpublish", "moderation.review",
  "business.review", "advertising.manage", "map.review", "events.review", "history.review", "tourism.review",
  "people.manage", "radio.manage", "careers.manage", "site.content", "staff.manage", "audit.read",
  "backup.read", "backup.create", "backup.restore", "staff.roles.manage", "order.manage",
  "map.places.manage", "map.places.import",
] as const;
export type AdminCapability = (typeof ADMIN_CAPABILITIES)[number];
export type Capabilities = Partial<Record<AdminCapability, boolean>>;

type Saved = { startInAdmin: boolean };

/** How long an answer is trusted before asking the database again: a "no" briefly, a "yes" a little longer. */
export const NO_ACCESS_RECHECK_MS = 60_000;
export const ACCESS_RECHECK_MS = 5 * 60_000;

type AdminModeStore = {
  loaded: boolean;
  /** When the current answer was learned (ms); 0 before the first answer. */
  checkedAt: number;
  /** Who the capabilities belong to; a different signed-in member re-checks. */
  userId: string | null;
  access: "unknown" | "yes" | "no";
  capabilities: Capabilities;
  startInAdmin: boolean;
  load: () => Promise<void>;
  /** force: ask the database even if a fresh answer is cached (Account screen, app resumed). */
  check: (userId: string | null, options?: { force?: boolean }) => Promise<boolean>;
  setStartInAdmin: (on: boolean) => void;
  reset: () => void;
};

// One check at a time per member: a check still running for someone who has since
// signed out is never handed to (or saved for) the next member.
let inFlight: { userId: string; promise: Promise<boolean> } | null = null;
/** The member the latest check was for (null after sign-out or reset). */
let currentMember: string | null = null;

export const useAdminMode = create<AdminModeStore>((set, get) => ({
  loaded: false,
  checkedAt: 0,
  userId: null,
  access: "unknown",
  capabilities: {},
  startInAdmin: false,
  load: async () => {
    if (get().loaded) return;
    const saved = await readJson<Partial<Saved>>(FILE, {});
    set({ loaded: true, startInAdmin: saved?.startInAdmin === true });
  },
  check: async (userId, options) => {
    currentMember = userId;
    if (!userId) {
      set({ userId: null, access: "no", capabilities: {}, checkedAt: Date.now() });
      return false;
    }
    const current = get();
    const age = Date.now() - current.checkedAt;
    const fresh = (current.access === "yes" && age < ACCESS_RECHECK_MS) || (current.access === "no" && age < NO_ACCESS_RECHECK_MS);
    if (!options?.force && current.userId === userId && fresh) {
      return current.access === "yes";
    }
    if (inFlight?.userId === userId) return await inFlight.promise;
    const run = (async () => {
      try {
        const db = supabase();
        const capabilities: Capabilities = {};
        const { data, error } = await db.rpc("staff_my_capabilities");
        if (!error && Array.isArray(data)) {
          for (const key of data) if (typeof key === "string" && (ADMIN_CAPABILITIES as readonly string[]).includes(key)) capabilities[key as AdminCapability] = true;
        } else {
          // Older database: ask capability by capability.
          const answers = await Promise.all(ADMIN_CAPABILITIES.map((capability) => db.rpc("has_capability", { p_capability: capability })));
          ADMIN_CAPABILITIES.forEach((capability, index) => {
            if (!answers[index].error && answers[index].data === true) capabilities[capability] = true;
          });
        }
        // Any staff capability opens admin mode; each section checks its own.
        const allowed = Object.values(capabilities).some(Boolean);
        // Signed out or switched account meanwhile: the answer belongs to nobody on screen.
        if (currentMember !== userId) return false;
        set({ userId, access: allowed ? "yes" : "no", capabilities, checkedAt: Date.now() });
        return allowed;
      } catch {
        // Offline or a database hiccup: stay "unknown" so the next look tries again.
        if (currentMember === userId) set({ userId, access: "unknown", capabilities: {} });
        return false;
      }
    })();
    inFlight = { userId, promise: run };
    // Cleared after the assignment above, even if the work failed straight away.
    void run.finally(() => { if (inFlight?.promise === run) inFlight = null; });
    return await run;
  },
  setStartInAdmin: (on) => {
    set({ startInAdmin: on });
    void writeJson(FILE, { startInAdmin: on } satisfies Saved);
  },
  reset: () => {
    currentMember = null;
    set({ userId: null, access: "unknown", capabilities: {}, checkedAt: 0 });
  },
}));

/** Full admins (owner, Super admin) can do everything; everyone else what their role covers. */
export function can(capabilities: Capabilities, capability: AdminCapability): boolean {
  if (capability === "staff.roles.manage") return capabilities["staff.roles.manage"] === true;
  return capabilities["admin.access"] === true || capabilities[capability] === true;
}

/** The person's role in plain words, for the dashboard greeting. */
export function roleLabel(capabilities: Capabilities): string {
  if (capabilities["staff.roles.manage"]) return "Owner";
  if (capabilities["admin.access"]) return "Super admin";
  return "Staff";
}
