/**
 * Small app preferences kept on this phone: Data Saver (see features/data/saver.ts), the last "What's new" version seen,
 * media downloads on mobile data, low-battery sync, the offline storage limit and chat backup schedule. One shared NetInfo
 * listener tells every picture whether it's on mobile data.
 */
import { create } from "zustand";
import NetInfo from "@react-native-community/netinfo";
import { readJson, writeJson } from "../../lib/storage";

const FILE = "app-prefs.v1";

/** "wifi": photos, videos and voice notes in chats download by themselves only on Wi-Fi. */
export type MediaDownload = "wifi" | "always";
export type BackupFrequency = "off" | "daily" | "weekly";
/** Offline storage limits offered in Settings → Storage & Data (MB). */
export const CACHE_LIMITS_MB = [100, 250, 500, 1000] as const;

type Prefs = {
  dataSaver: boolean;
  saverOnMobileData: boolean;
  whatsNewSeen: string | null;
  brandedScreenshots: boolean;
  mediaOnMobileData: MediaDownload;
  /** Skip heavy background work (refreshing everything, backups, media downloads) when the battery is low. */
  batterySaver: boolean;
  cacheLimitMb: number;
  backupFrequency: BackupFrequency;
  /** Optional app-update popups (required updates always show). */
  updateNotices: boolean;
  /** "Update automatically": new versions open in Google Play by themselves (once each, on Wi-Fi). */
  autoUpdate: boolean;
};
type PrefsStore = Prefs & {
  loaded: boolean;
  cellular: boolean;
  /** Battery at 20% or less (not charging), or the phone's own battery saver is on. Never saved. */
  lowBattery: boolean;
  setLowBattery: (low: boolean) => void;
  load: () => Promise<void>;
  setDataSaver: (on: boolean) => void;
  setSaverOnMobileData: (on: boolean) => void;
  markWhatsNewSeen: (version: string) => void;
  setBrandedScreenshots: (on: boolean) => void;
  setMediaOnMobileData: (value: MediaDownload) => void;
  setBatterySaver: (on: boolean) => void;
  setCacheLimitMb: (mb: number) => void;
  setBackupFrequency: (value: BackupFrequency) => void;
  setUpdateNotices: (on: boolean) => void;
  setAutoUpdate: (on: boolean) => void;
};

function saved(state: Prefs): Prefs {
  return {
    dataSaver: state.dataSaver,
    saverOnMobileData: state.saverOnMobileData,
    whatsNewSeen: state.whatsNewSeen,
    brandedScreenshots: state.brandedScreenshots,
    mediaOnMobileData: state.mediaOnMobileData,
    batterySaver: state.batterySaver,
    cacheLimitMb: state.cacheLimitMb,
    backupFrequency: state.backupFrequency,
    updateNotices: state.updateNotices,
    autoUpdate: state.autoUpdate,
  };
}

function persist(prefs: Prefs): void {
  void writeJson(FILE, saved(prefs));
}

let netStarted = false;

export const usePrefs = create<PrefsStore>((set, get) => {
  const update = (patch: Partial<Prefs>) => {
    set(patch);
    persist({ ...get(), ...patch });
  };
  return {
    dataSaver: false,
    // On by default: mobile data costs money, Wi-Fi usually does not.
    saverOnMobileData: true,
    whatsNewSeen: null,
    // On by default: a screenshot offers a branded version to share.
    brandedScreenshots: true,
    // Same as before this setting existed: chat media loads on any connection.
    mediaOnMobileData: "always",
    batterySaver: true,
    cacheLimitMb: 250,
    backupFrequency: "off",
    updateNotices: true,
    autoUpdate: false,
    loaded: false,
    cellular: false,
    lowBattery: false,
    setLowBattery: (low) => { if (low !== get().lowBattery) set({ lowBattery: low }); },
    load: async () => {
      if (!netStarted) {
        netStarted = true;
        try {
          NetInfo.addEventListener((state) => {
            // Mobile data, or a hotspot Android marks as metered.
            const details = state.details as { isConnectionExpensive?: boolean } | null;
            const cellular = state.type === "cellular" || details?.isConnectionExpensive === true;
            if (cellular !== get().cellular) set({ cellular });
          });
        } catch {
          // no network info: treat as Wi-Fi (pictures shown)
        }
      }
      if (get().loaded) return;
      const file = await readJson<Partial<Prefs>>(FILE, {});
      set({
        loaded: true,
        dataSaver: file?.dataSaver === true,
        saverOnMobileData: file?.saverOnMobileData !== false,
        whatsNewSeen: typeof file?.whatsNewSeen === "string" ? file.whatsNewSeen : null,
        brandedScreenshots: file?.brandedScreenshots !== false,
        mediaOnMobileData: file?.mediaOnMobileData === "wifi" ? "wifi" : "always",
        batterySaver: file?.batterySaver !== false,
        cacheLimitMb: typeof file?.cacheLimitMb === "number" && (CACHE_LIMITS_MB as readonly number[]).includes(file.cacheLimitMb) ? file.cacheLimitMb : 250,
        backupFrequency: file?.backupFrequency === "daily" || file?.backupFrequency === "weekly" ? file.backupFrequency : "off",
        updateNotices: file?.updateNotices !== false,
        autoUpdate: file?.autoUpdate === true,
      });
    },
    setDataSaver: (on) => update({ dataSaver: on }),
    setSaverOnMobileData: (on) => update({ saverOnMobileData: on }),
    markWhatsNewSeen: (version) => update({ whatsNewSeen: version }),
    setBrandedScreenshots: (on) => update({ brandedScreenshots: on }),
    setMediaOnMobileData: (value) => update({ mediaOnMobileData: value }),
    setBatterySaver: (on) => update({ batterySaver: on }),
    setCacheLimitMb: (mb) => update({ cacheLimitMb: mb }),
    setBackupFrequency: (value) => update({ backupFrequency: value }),
    setUpdateNotices: (on) => update({ updateNotices: on }),
    setAutoUpdate: (on) => update({ autoUpdate: on }),
  };
});

/**
 * Pictures are always shown. Data Saver now shrinks them instead of hiding them
 * (features/data/images.ts), which keeps stories readable on mobile data.
 */
export function usePicturesAllowed(): boolean {
  return true;
}

/** Chat media may download by itself right now (false on mobile data when set to Wi-Fi only). */
export function useAutoDownloadMedia(): boolean {
  return usePrefs((s) => s.mediaOnMobileData === "always" || !s.cellular);
}
