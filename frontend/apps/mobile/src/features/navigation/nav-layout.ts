/**
 * The adaptive bottom bar (§18): the fit rules live in nav-fit.ts; this file
 * adds the per-device choice (Me > Settings > Navigation), the hook that
 * measures the real screen, and the hide-on-scroll / full-screen controls.
 */
import { useEffect, useMemo } from "react";
import { useWindowDimensions } from "react-native";
import { File, Paths } from "expo-file-system";
import { create } from "zustand";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useEffectiveTextScale } from "../../components/ui/text";

import { SECTION_ORDER, computeNavLayout, type NavLayout, type SectionKey } from "./nav-fit";

export * from "./nav-fit";

// ---------------------------------------------------------------------------
// Per-device choice (Me > Settings > Navigation). Stored in the app's data
// folder, so it belongs to this phone and resets with a reinstall.
// ---------------------------------------------------------------------------
const FILE_NAME = "nav-layout.v1.json";

type NavPrefsStore = {
  loaded: boolean;
  /** Sections the person moved to More; null = automatic. */
  userMore: SectionKey[] | null;
  load: () => void;
  setUserMore: (more: SectionKey[] | null) => void;
};

function navFile(): File {
  return new File(Paths.document, FILE_NAME);
}

export const useNavPrefs = create<NavPrefsStore>((set) => ({
  loaded: false,
  userMore: null,
  load: () => {
    try {
      const file = navFile();
      if (file.exists) {
        const parsed = JSON.parse(file.textSync()) as { more?: unknown };
        const more = Array.isArray(parsed.more) ? (parsed.more.filter((key) => (SECTION_ORDER as readonly string[]).includes(String(key)) && key !== "home") as SectionKey[]) : null;
        set({ userMore: more, loaded: true });
        return;
      }
    } catch {
      /* fall back to automatic */
    }
    set({ loaded: true });
  },
  setUserMore: (more) => {
    set({ userMore: more });
    try {
      const file = navFile();
      if (more === null) {
        if (file.exists) file.delete();
        return;
      }
      if (!file.exists) file.create({ overwrite: true });
      file.write(JSON.stringify({ more }));
    } catch {
      /* the choice still applies until the app closes */
    }
  },
}));

/** The live layout for this screen; the tab layout and the bar both use it, so they always agree. */
export function useNavLayout(): NavLayout {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const textScale = useEffectiveTextScale();
  const userMore = useNavPrefs((s) => s.userMore);
  return useMemo(
    () => computeNavLayout({ width, height, textScale, userMore, insetsLeft: insets.left, insetsRight: insets.right }),
    [width, height, textScale, userMore, insets.left, insets.right],
  );
}

// ---------------------------------------------------------------------------
// Bar visibility: hidden while scrolling down a long list (back on scroll up),
// and while a screen asks for the full screen (Live, video, a journey).
// ---------------------------------------------------------------------------
type NavChrome = {
  scrollHidden: boolean;
  hiddenBy: Record<string, true>;
  setScrollHidden: (hidden: boolean) => void;
  hide: (reason: string) => void;
  show: (reason: string) => void;
};

export const useNavChrome = create<NavChrome>((set, get) => ({
  scrollHidden: false,
  hiddenBy: {},
  setScrollHidden: (hidden) => { if (get().scrollHidden !== hidden) set({ scrollHidden: hidden }); },
  hide: (reason) => set((s) => ({ hiddenBy: { ...s.hiddenBy, [reason]: true } })),
  show: (reason) => set((s) => {
    if (!s.hiddenBy[reason]) return s;
    const next = { ...s.hiddenBy };
    delete next[reason];
    return { hiddenBy: next };
  }),
}));

/** Scroll handler for long tab lists: hides the bar on scroll down, brings it back on scroll up. */
export function navScrollHandler(): (event: { nativeEvent: { contentOffset: { y: number } } }) => void {
  let last = 0;
  return (event) => {
    const y = event.nativeEvent.contentOffset.y;
    const delta = y - last;
    if (Math.abs(delta) < 12) return;
    last = y;
    const chrome = useNavChrome.getState();
    if (y < 80) chrome.setScrollHidden(false);
    else chrome.setScrollHidden(delta > 0);
  };
}

/** Stable scroll handler for one list; the bar comes back when the list goes away. */
export function useNavScroll(): (event: { nativeEvent: { contentOffset: { y: number } } }) => void {
  const handler = useMemo(() => navScrollHandler(), []);
  useEffect(() => () => useNavChrome.getState().setScrollHidden(false), []);
  return handler;
}
