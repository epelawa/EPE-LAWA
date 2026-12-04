/**
 * Small app preferences kept on this phone: Data saver (story pictures only
 * on Wi-Fi) and the last "What's new" version seen. One shared NetInfo
 * listener tells every picture whether it's on mobile data.
 */
import { create } from "zustand";
import NetInfo from "@react-native-community/netinfo";
import { readJson, writeJson } from "../../lib/storage";

const FILE = "app-prefs.v1";

type Prefs = { dataSaver: boolean; whatsNewSeen: string | null };
type PrefsStore = Prefs & {
  loaded: boolean;
  cellular: boolean;
  load: () => Promise<void>;
  setDataSaver: (on: boolean) => void;
  markWhatsNewSeen: (version: string) => void;
};

let netStarted = false;

export const usePrefs = create<PrefsStore>((set, get) => ({
  dataSaver: false,
  whatsNewSeen: null,
  loaded: false,
  cellular: false,
  load: async () => {
    if (!netStarted) {
      netStarted = true;
      try {
        NetInfo.addEventListener((state) => {
          const cellular = state.type === "cellular";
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
      whatsNewSeen: typeof saved?.whatsNewSeen === "string" ? saved.whatsNewSeen : null,
    });
  },
  setDataSaver: (on) => {
    set({ dataSaver: on });
    void writeJson(FILE, { dataSaver: on, whatsNewSeen: get().whatsNewSeen });
  },
  markWhatsNewSeen: (version) => {
    set({ whatsNewSeen: version });
    void writeJson(FILE, { dataSaver: get().dataSaver, whatsNewSeen: version });
  },
}));

/** False while Data saver is on and the phone is on mobile data. */
export function usePicturesAllowed(): boolean {
  const dataSaver = usePrefs((s) => s.dataSaver);
  const cellular = usePrefs((s) => s.cellular);
  return !(dataSaver && cellular);
}
