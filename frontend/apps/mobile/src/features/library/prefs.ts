/**
 * Small app preferences kept on this phone: Data Saver (see features/data/saver.ts) and the last "What's new" version seen. One shared NetInfo
 * listener tells every picture whether it's on mobile data.
 */
import { create } from "zustand";
import NetInfo from "@react-native-community/netinfo";
import { readJson, writeJson } from "../../lib/storage";

const FILE = "app-prefs.v1";

type Prefs = { dataSaver: boolean; saverOnMobileData: boolean; whatsNewSeen: string | null };
type PrefsStore = Prefs & {
  loaded: boolean;
  cellular: boolean;
  load: () => Promise<void>;
  setDataSaver: (on: boolean) => void;
  setSaverOnMobileData: (on: boolean) => void;
  markWhatsNewSeen: (version: string) => void;
};

let netStarted = false;

export const usePrefs = create<PrefsStore>((set, get) => ({
  dataSaver: false,
  // On by default: mobile data costs money, Wi-Fi usually does not.
  saverOnMobileData: true,
  whatsNewSeen: null,
  loaded: false,
  cellular: false,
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
    const saved = await readJson<Partial<Prefs>>(FILE, {});
    set({
      loaded: true,
      dataSaver: saved?.dataSaver === true,
      saverOnMobileData: saved?.saverOnMobileData !== false,
      whatsNewSeen: typeof saved?.whatsNewSeen === "string" ? saved.whatsNewSeen : null,
    });
  },
  setDataSaver: (on) => {
    set({ dataSaver: on });
    void writeJson(FILE, { dataSaver: on, saverOnMobileData: get().saverOnMobileData, whatsNewSeen: get().whatsNewSeen });
  },
  setSaverOnMobileData: (on) => {
    set({ saverOnMobileData: on });
    void writeJson(FILE, { dataSaver: get().dataSaver, saverOnMobileData: on, whatsNewSeen: get().whatsNewSeen });
  },
  markWhatsNewSeen: (version) => {
    set({ whatsNewSeen: version });
    void writeJson(FILE, { dataSaver: get().dataSaver, saverOnMobileData: get().saverOnMobileData, whatsNewSeen: version });
  },
}));

/**
 * Pictures are always shown. Data Saver now shrinks them instead of hiding them
 * (features/data/images.ts), which keeps stories readable on mobile data.
 */
export function usePicturesAllowed(): boolean {
  return true;
}
