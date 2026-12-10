import { useEffect, type ReactElement } from "react";
import { useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ContentInsetContext, contentFrame } from "../../src/lib/content-frame";
import { TopTabs } from "expo-router/js-top-tabs";
import { colors } from "../../src/theme";
import { TabBar } from "../../src/components/ui/tab-bar";
import { sectionSwipeFree, useGestures } from "../../src/features/gestures/store";
import { useKeyboardOpen } from "../../src/lib/keyboard";
import { useReduceMotion } from "../../src/lib/motion";
import { useJourney } from "../../src/features/journey/store";
import { NAV, SECTION_LABELS, useNavLayout, useNavPrefs, type SectionKey } from "../../src/features/navigation/nav-layout";

/**
 * The main sections. Default bar order: Home, News, Square, Itan Ilu Mi,
 * Discover, Radio, with Me as its own round button. The pager follows what the
 * person sees: sections in the pill first, then the ones in More, then Me, so a
 * swipe always lands on the neighbour shown in the bar (WhatsApp / Telegram
 * style, follows the finger, snaps past ~30% or on a flick, no wrap-around).
 * Every section is mounted and stays attached to the pager, so a swipe shows the
 * next section straight away (see offscreenPageLimit below).
 *
 * The swipe pauses while something else owns horizontal gestures (map, carousels,
 * viewers, Live, video, a journey, sub-tab swipes), while the keyboard is open, and
 * when Settings > Gestures > "Swipe between sections" is off. The bar always
 * works, so there is a tap alternative for every swipe.
 */
/** Every section, declared once; the pager shows them in the person's bar order. */
const SCREENS: Record<SectionKey | "me", ReactElement> = {
  home: <TopTabs.Screen key="home" name="home" options={{ title: "Home", lazy: false }} />,
  news: <TopTabs.Screen key="news" name="news" options={{ title: SECTION_LABELS.news }} />,
  square: <TopTabs.Screen key="square" name="square" options={{ title: SECTION_LABELS.square }} />,
  itan: <TopTabs.Screen key="itan" name="itan" options={{ title: SECTION_LABELS.itan }} />,
  discover: <TopTabs.Screen key="discover" name="discover" options={{ title: SECTION_LABELS.discover }} />,
  radio: <TopTabs.Screen key="radio" name="radio" options={{ title: SECTION_LABELS.radio }} />,
  me: <TopTabs.Screen key="me" name="me" options={{ title: "Me" }} />,
};

export default function TabsLayout() {
  const enabled = useGestures((g) => g.sections);
  const free = useGestures((g) => sectionSwipeFree(g.locks));
  const keyboard = useKeyboardOpen();
  const reduce = useReduceMotion();
  const journey = useJourney((j) => j.phase === "active" || j.phase === "routing");
  const layout = useNavLayout();
  const insets = useSafeAreaInsets();
  useEffect(() => {
    void useGestures.getState().load();
    useNavPrefs.getState().load();
  }, []);
  const swipe = enabled && free && !keyboard && !journey;
  // Side rail (tablets, tight landscape): content starts to the right of it.
  const railPadding = layout.mode === "rail" ? NAV.railWidth + insets.left : 0;
  // Tablets / wide landscape: sections sit in a centred reading column beside the rail.
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const { gutter } = contentFrame(windowWidth, railPadding, windowHeight);
  return (
    <ContentInsetContext.Provider value={railPadding}>
    <TopTabs
      tabBarPosition="bottom"
      tabBar={(props) => <TabBar {...props} />}
      overScrollMode="always"
      keyboardDismissMode="none"
      // Keep every section attached to the native pager (WhatsApp-style): the page you
      // swipe to is already drawn, never a blank screen that fills in after landing.
      // (Android's pager otherwise detaches pages more than one step away.)
      offscreenPageLimit={layout.order.length}
      screenOptions={{
        swipeEnabled: swipe,
        animationEnabled: !reduce,
        lazy: true,
        lazyPreloadDistance: 1,
        sceneStyle: { backgroundColor: colors.cloud, paddingLeft: railPadding + gutter, paddingRight: gutter },
      }}
    >
      {layout.order.map((name) => SCREENS[name])}
    </TopTabs>
    </ContentInsetContext.Provider>
  );
}
