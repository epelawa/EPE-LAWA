import { Tabs } from "expo-router";
import { colors } from "../../src/theme";
import { TabBar } from "../../src/components/ui/tab-bar";

/** The five approved tabs: "home", "news", "square", "discover", "radio". */
export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.cloud } }}
    >
      <Tabs.Screen name="home" options={{ title: "Home" }} />
      <Tabs.Screen name="news" options={{ title: "News" }} />
      <Tabs.Screen name="square" options={{ title: "Square" }} />
      <Tabs.Screen name="discover" options={{ title: "Discover" }} />
      <Tabs.Screen name="radio" options={{ title: "Radio" }} />
    </Tabs>
  );
}
