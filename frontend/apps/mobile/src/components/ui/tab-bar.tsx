import { useEffect, useRef, useState } from "react";
import { Animated, Platform, Pressable, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import type { ComponentProps } from "react";
import type { Tabs } from "expo-router";
import { colors, radius, shadow, spacing } from "../../theme";
import { AppText } from "./text";
import { useRadioStore } from "../../features/radio/store";
import { router } from "expo-router";
import { Avatar } from "./avatar";
import { memberAvatarUrl, memberName, useAuth } from "../../stores/auth";
import { haptic } from "../../lib/haptics";
import { GlassFill, useReduceTransparency } from "./glass";

export type BottomTabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>["tabBar"]>>[0];

/** Height of the floating bar itself (without the safe-area gap). */
export const TAB_BAR_HEIGHT = 64;

const ICONS: Record<string, [keyof typeof Ionicons.glyphMap, keyof typeof Ionicons.glyphMap]> = {
  home: ["home", "home-outline"],
  news: ["newspaper", "newspaper-outline"],
  square: ["chatbubbles", "chatbubbles-outline"],
  discover: ["compass", "compass-outline"],
  radio: ["radio", "radio-outline"],
};

/**
 * Expo Router names a tab folder's screen "home/index" (not "home"), so the
 * icon lookup uses the folder name. Without this every tab fell back to the
 * placeholder dot.
 */
export function tabKey(routeName: string): string {
  return routeName.split("/").find((segment) => segment in ICONS) ?? routeName;
}

/** Active icons grow and lift slightly; inactive ones settle back. */
function TabIcon({ focused, on, off }: { focused: boolean; on: keyof typeof Ionicons.glyphMap; off: keyof typeof Ionicons.glyphMap }) {
  const lift = useRef(new Animated.Value(focused ? 1 : 0)).current;
  useEffect(() => {
    Animated.spring(lift, { toValue: focused ? 1 : 0, useNativeDriver: true, friction: 6, tension: 140 }).start();
  }, [focused, lift]);
  const scale = lift.interpolate({ inputRange: [0, 1], outputRange: [1, 1.14] });
  const translateY = lift.interpolate({ inputRange: [0, 1], outputRange: [0, -1] });
  return (
    <Animated.View style={{ transform: [{ scale }, { translateY }] }}>
      <Ionicons name={focused ? on : off} size={21} color={focused ? colors.white : colors.silver} />
    </Animated.View>
  );
}

/**
 * Floating navy dock with a sliding highlight behind the active tab. Labels
 * stay visible (no guessing what an icon means) and every target is ≥ 48 dp.
 */
export function TabBar({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const [width, setWidth] = useState(0);
  const reduceTransparency = useReduceTransparency();
  // Real blur on iOS. On Android the dock lives inside the blur source (the app content),
  // so it keeps its solid tint there — same look, no per-frame cost on low-end phones.
  const iosGlass = Platform.OS === "ios" && !reduceTransparency;
  const slide = useRef(new Animated.Value(state.index)).current;
  // Five tabs plus the profile button (opens Settings) at the end of the dock.
  const count = state.routes.length + 1;

  useEffect(() => {
    Animated.spring(slide, { toValue: state.index, useNativeDriver: true, friction: 9, tension: 90 }).start();
  }, [state.index, slide]);

  const slot = width > 0 ? (width - spacing.xs * 2) / count : 0;
  const onLayout = (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width);

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, spacing.sm) }]}>
      <View style={[styles.bar, iosGlass && styles.barGlass]} onLayout={onLayout} accessibilityRole="tablist">
        {iosGlass ? <GlassFill /> : null}
        {slot > 0 ? (
          <Animated.View
            style={[
              styles.highlight,
              { width: slot, transform: [{ translateX: Animated.multiply(slide, slot) }] },
            ]}
          />
        ) : null}
        {state.routes.map((route, index) => {
          const focused = state.index === index;
          const options = descriptors[route.key]?.options;
          const label = typeof options?.title === "string" ? options.title : route.name;
          const [on, off] = ICONS[tabKey(route.name)] ?? ["ellipse", "ellipse-outline"];
          const onPress = () => {
            const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
            if (!focused && !event.defaultPrevented) {
              haptic.select();
              navigateToTab(route.key);
            }
          };
          return (
            <Pressable
              key={route.key}
              onPress={onPress}
              onLongPress={() => emitter.emit({ type: "tabLongPress", target: route.key })}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={label}
              style={styles.item}
            >
              <TabIcon focused={focused} on={on} off={off} />
              <AppText variant="caption" numberOfLines={1} style={[styles.label, { color: focused ? colors.white : colors.silver }]}>
                {label}
              </AppText>
            </Pressable>
          );
        })}
        <ProfileTab />
      </View>
    </View>
  );
}

/** Last dock item: the member's photo (or a person icon for guests) → Settings. */
function ProfileTab() {
  const session = useAuth((s) => s.session);
  const profile = useAuth((s) => s.profile);
  const uri = memberAvatarUrl(session, profile);
  return (
    <Pressable
      onPress={() => {
        haptic.select();
        router.push("/account");
      }}
      accessibilityRole="button"
      accessibilityLabel={session ? "Your profile and settings" : "Settings and sign in"}
      style={({ pressed }) => [styles.item, pressed && { opacity: 0.75 }]}
    >
      {session ? (
        <View style={styles.avatarRing}>
          <Avatar name={memberName(session, profile)} uri={uri} size={24} />
        </View>
      ) : (
        <Ionicons name="person-circle-outline" size={23} color={colors.silver} />
      )}
      <AppText variant="caption" numberOfLines={1} style={[styles.label, { color: colors.silver }]}>
        {session ? "Me" : "Profile"}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: spacing.md },
  bar: {
    height: TAB_BAR_HEIGHT,
    flexDirection: "row",
    backgroundColor: colors.midnight,
    borderRadius: radius.xl,
    padding: spacing.xs,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.16)",
    ...shadow.raised,
  },
  barGlass: { backgroundColor: "rgba(10,16,35,0.7)" },
  highlight: {
    position: "absolute",
    top: spacing.xs,
    bottom: spacing.xs,
    left: spacing.xs,
    borderRadius: radius.lg,
    backgroundColor: colors.royalSteel,
  },
  item: { flex: 1, alignItems: "center", justifyContent: "center", gap: 2 },
  label: { fontSize: 10, lineHeight: 13, fontWeight: "700" },
  avatarRing: { borderRadius: 14, borderWidth: 1.5, borderColor: colors.silver, padding: 1 },
});

/** Bottom padding for scrollable tab content: clears the dock (and the mini-player when it shows). */
export function useTabContentPadding(): number {
  const insets = useSafeAreaInsets();
  const miniVisible = useRadioStore((s) => s.started && !s.miniHidden);
  return Math.max(insets.bottom, spacing.sm) + TAB_BAR_HEIGHT + spacing.xl + (miniVisible ? 64 : 0);
}
