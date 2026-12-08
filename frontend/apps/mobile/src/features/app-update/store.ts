/**
 * App update popup state. The newest version (and an optional minimum) is set
 * in Admin Settings → App updates and read from the public `app.update`
 * setting after the splash and whenever the app comes back to the front
 * (at most every 30 minutes). "Remind me later" is remembered on this phone
 * for a day. A failed check shows nothing.
 */
import { usePrefs } from "../library/prefs";
import { Platform } from "react-native";
import * as Application from "expo-application";
import Constants from "expo-constants";
import { create } from "zustand";
import { supabase } from "../../lib/supabase";
import { readJson, writeJson } from "../../lib/storage";
import { decideUpdate, readUpdateSettings, snoozeFor, type Snooze, type UpdateDecision, type UpdateSettings } from "./decide";

const SNOOZE_FILE = "app-update";
const RECHECK_MS = 30 * 60 * 1000;
const FALLBACK_PACKAGE = "com.epelawa.mobile";

/** The version name this build was made with ("1.1.0"). */
export function currentAppVersion(): string | null {
  return Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? null;
}

/** The build number (Android versionCode / iOS build), shown next to the version in Admin. */
export function currentAppBuild(): string | null {
  return Application.nativeBuildVersion ?? null;
}

export function appPackageName(): string {
  return Application.applicationId ?? Constants.expoConfig?.android?.package ?? FALLBACK_PACKAGE;
}

export async function fetchUpdateSettings(): Promise<UpdateSettings> {
  const { data, error } = await supabase().from("app_settings").select("value").eq("key", "app.update").maybeSingle();
  if (error) throw error;
  return readUpdateSettings(data?.value ?? null);
}

type AppUpdateStore = {
  decision: UpdateDecision;
  settings: UpdateSettings | null;
  checkedAt: number;
  checking: boolean;
  /** `manual`: "Check for updates" in Me, which also ignores "Remind me later". Resolves with the decision. */
  check: (options?: { force?: boolean; manual?: boolean }) => Promise<UpdateDecision | null>;
  remindLater: () => Promise<void>;
};

export const useAppUpdate = create<AppUpdateStore>((set, get) => ({
  decision: { kind: "none" },
  settings: null,
  checkedAt: 0,
  checking: false,
  check: async ({ force = false, manual = false } = {}) => {
    const { checking, checkedAt } = get();
    if (checking || (!force && !manual && Date.now() - checkedAt < RECHECK_MS)) return null;
    set({ checking: true });
    try {
      const auto = usePrefs.getState().autoUpdate;
      // "Update automatically" ignores "Remind me later": a new version is handled as soon as it's out.
      const [settings, snooze] = await Promise.all([fetchUpdateSettings(), manual || auto ? Promise.resolve(null) : readJson<Snooze>(SNOOZE_FILE, null)]);
      const decided = decideUpdate({ current: currentAppVersion(), settings, snooze, now: Date.now(), platform: Platform.OS });
      // "Update notices" off (Settings → Notifications): optional updates wait for "Check for updates".
      // Required (critical) updates always show.
      const quiet = !manual && !auto && decided.kind === "optional" && !usePrefs.getState().updateNotices;
      const decision: UpdateDecision = quiet ? { kind: "none" } : decided;
      set({ settings, decision, checkedAt: Date.now() });
      return decision;
    } catch {
      // Offline or the setting is unreadable: keep whatever was decided before (usually nothing).
      set({ checkedAt: Date.now() });
      return null;
    } finally {
      set({ checking: false });
    }
  },
  remindLater: async () => {
    const { decision } = get();
    if (decision.kind !== "optional") return;
    set({ decision: { kind: "none" } });
    await writeJson(SNOOZE_FILE, snoozeFor(decision.latest, Date.now()));
  },
}));
