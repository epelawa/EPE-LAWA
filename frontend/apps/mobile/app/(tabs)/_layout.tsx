import { Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "../../src/theme";

const TAB_ICONS = {
  home: { focused: "home", outline: "home-outline" },
  news: { focused: "newspaper", outline: "newspaper-outline" },
  square: { focused: "people", outline: "people-outline" },
  discover: { focused: "compass", outline: "compass-outline" },
  radio: { focused: "radio", outline: "radio-outline" },
} as const;

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.forest },
        headerTintColor: colors.ivory,
        tabBarActiveTintColor: colors.forest,
        tabBarInactiveTintColor: colors.charcoalMuted,
        tabBarStyle: { backgroundColor: colors.white, borderTopColor: colors.hairline },
      }}
    >
      <Tabs.Screen name="home" options={{ title: "Home", tabBarIcon: tabIcon("home") }} />
      <Tabs.Screen name="news" options={{ title: "News", tabBarIcon: tabIcon("news") }} />
      <Tabs.Screen name="square" options={{ title: "Village Square", tabBarIcon: tabIcon("square") }} />
      <Tabs.Screen name="discover" options={{ title: "Discover", tabBarIcon: tabIcon("discover") }} />
      <Tabs.Screen name="radio" options={{ title: "Radio", tabBarIcon: tabIcon("radio") }} />
    </Tabs>
  );
}

function tabIcon(key: keyof typeof TAB_ICONS) {
  return ({ focused }: { focused: boolean }) => (
    <Ionicons
      name={(focused ? TAB_ICONS[key].focused : TAB_ICONS[key].outline) as never}
      size={22}
      color={focused ? colors.forest : colors.charcoalMuted}
    />
  );
}
