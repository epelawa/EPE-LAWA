import { Tabs } from "expo-router";
import { colors } from "../../src/theme";
import { TabBar } from "../../src/components/ui/tab-bar";

/**
 * Bottom navigation: Home, News, Square, the raised Itan Ilu Mi centre button,
 * Discover and Radio; "Me" (profile and settings) is the last slot of the bar.
 */
export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.cloud } }}
    >
      <Tabs.Screen name="home" options={{ title: "Home" }} />
      <Tabs.Screen name="news" options={{ title: "News" }} />
      <Tabs.Screen name="square" options={{ title: "Square" }} />
      <Tabs.Screen name="itan" options={{ title: "Itan Ilu Mi" }} />
      <Tabs.Screen name="discover" options={{ title: "Discover" }} />
      <Tabs.Screen name="radio" options={{ title: "Radio" }} />
    </Tabs>
  );
}
