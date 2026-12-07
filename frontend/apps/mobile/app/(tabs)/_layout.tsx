import { useEffect } from "react";
import { TopTabs } from "expo-router/js-top-tabs";
import { colors } from "../../src/theme";
import { TabBar } from "../../src/components/ui/tab-bar";
import { sectionSwipeFree, useGestures } from "../../src/features/gestures/store";
import { useKeyboardOpen } from "../../src/lib/keyboard";
import { useReduceMotion } from "../../src/lib/motion";
import { useJourney } from "../../src/features/journey/store";

/**
 * The main sections, in bar order: Home, News, Square, Itan Ilu Mi (raised centre
 * button), Discover, Radio and Me. Swipe left/right anywhere on a section to move
 * to the next one (WhatsApp / Telegram style): the page follows the finger and
 * snaps past ~30% of the width or on a flick, with no wrap-around at the ends.
 * Every section stays mounted once visited, so scroll position, data and state are
 * kept; the neighbours of the current section are preloaded.
 *
 * The swipe pauses while something else owns horizontal gestures (map, carousels,
 * viewers, Live, video, a journey, sub-tab swipes), while the keyboard is open, and
 * when Settings > Gestures > "Swipe between sections" is off. The bottom bar always
 * works, so there is a tap alternative for every swipe.
 */
export default function TabsLayout() {
  const enabled = useGestures((g) => g.sections);
  const free = useGestures((g) => sectionSwipeFree(g.locks));
  const keyboard = useKeyboardOpen();
  const reduce = useReduceMotion();
  const journey = useJourney((j) => j.phase === "active" || j.phase === "routing");
  useEffect(() => void useGestures.getState().load(), []);
  const swipe = enabled && free && !keyboard && !journey;
  return (
    <TopTabs
      tabBarPosition="bottom"
      tabBar={(props) => <TabBar {...props} />}
      overScrollMode="always"
      keyboardDismissMode="none"
      screenOptions={{
        swipeEnabled: swipe,
        animationEnabled: !reduce,
        lazy: true,
        lazyPreloadDistance: 1,
        sceneStyle: { backgroundColor: colors.cloud },
      }}
    >
      <TopTabs.Screen name="home" options={{ title: "Home", lazy: false }} />
      <TopTabs.Screen name="news" options={{ title: "News" }} />
      <TopTabs.Screen name="square" options={{ title: "Square" }} />
      <TopTabs.Screen name="itan" options={{ title: "Itan Ilu Mi" }} />
      <TopTabs.Screen name="discover" options={{ title: "Discover" }} />
      <TopTabs.Screen name="radio" options={{ title: "Radio" }} />
      <TopTabs.Screen name="me" options={{ title: "Me" }} />
    </TopTabs>
  );
}
