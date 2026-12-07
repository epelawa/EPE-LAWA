import { useEffect, useRef, useState } from "react";
import { Animated, Platform, Pressable, StyleSheet, View, useWindowDimensions, type LayoutChangeEvent } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import type { MaterialTopTabBarProps } from "expo-router/js-top-tabs";
import { colors, radius, shadow, spacing } from "../../theme";
import { AppText, useEffectiveTextScale } from "./text";
import { useRadioStore } from "../../features/radio/store";
import { useGestures } from "../../features/gestures/store";
import { Avatar } from "./avatar";
import { memberAvatarUrl, memberName, useAuth } from "../../stores/auth";
import { haptic } from "../../lib/haptics";
import { GlassFill, useReduceTransparency } from "./glass";

export type BottomTabBarProps = MaterialTopTabBarProps;

/** Height of the floating bar itself (without the safe-area gap). */
export const TAB_BAR_HEIGHT = 64;

const ICONS: Record<string, [keyof typeof Ionicons.glyphMap, keyof typeof Ionicons.glyphMap]> = {
  home: ["home", "home-outline"],
  news: ["newspaper", "newspaper-outline"],
  square: ["chatbubbles", "chatbubbles-outline"],
  discover: ["compass", "compass-outline"],
  radio: ["radio", "radio-outline"],
  itan: ["book", "book-outline"],
  me: ["person-circle", "person-circle-outline"],
};

/** The raised centre button (Itan Ilu Mi): its own warm colour so it stands out on the navy dock. */
export const CENTER_TAB = "itan";
const CENTER_GRADIENT = ["#E79A2E", "#B9582B"] as const;
const CENTER_GLOW = "#F2B14C";

/** Short labels so seven slots fit on a 320 dp phone. */
const SHORT_LABELS: Record<string, string> = { itan: "Itan Ilu Mi" };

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
      <Ionicons name={focused ? on : off} size={20} color={focused ? colors.white : colors.silver} />
    </Animated.View>
  );
}

/**
 * Floating navy dock with a sliding highlight behind the active tab. Labels
 * stay visible (no guessing what an icon means) and every target is ≥ 48 dp.
 */
export function TabBar({ state, descriptors, emitter, navigateToTab, position }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const landscape = window.width > window.height;
  const [width, setWidth] = useState(0);
  const reduceTransparency = useReduceTransparency();
  const textScale = useEffectiveTextScale();
  // Real blur on iOS. On Android the dock lives inside the blur source (the app content),
  // so it keeps its solid tint there — same look, no per-frame cost on low-end phones.
  const iosGlass = Platform.OS === "ios" && !reduceTransparency;
  // Seven sections (Itan Ilu Mi raised in the middle, Me last). The highlight is driven by
  // the pager position, so it slides with the finger during a section swipe.
  const count = state.routes.length;
  const centerIndex = state.routes.findIndex((route) => tabKey(route.name) === CENTER_TAB);
  const routeKeys = state.routes.map((route) => route.key);
  const currentIndex = state.index;

  // Sub-tab swipes past the first/last tab continue here (no wrap-around).
  useEffect(() => {
    useGestures.getState().setNavigator((direction) => {
      const target = currentIndex + direction;
      const key = routeKeys[target];
      if (!key) return false;
      navigateToTab(key);
      return true;
    });
    return () => useGestures.getState().setNavigator(null);
  }, [currentIndex, routeKeys.join("|"), navigateToTab]); // eslint-disable-line react-hooks/exhaustive-deps

  const slot = width > 0 ? (width - spacing.xs * 2) / count : 0;
  const onLayout = (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width);
  // Labels shrink with the slot and the text size, and hide before they would overflow.
  const showLabels = slot === 0 || (slot >= 40 && textScale <= 1.45);
  const labelSize = Math.min(11, 10 * Math.min(textScale, 1.15));

  return (
    <View pointerEvents="box-none" style={[styles.wrap, landscape && styles.wrapLandscape, { paddingBottom: Math.max(insets.bottom, landscape ? spacing.xs : spacing.sm) }]}>
      <View style={[styles.bar, landscape && styles.barLandscape, iosGlass && styles.barGlass]} onLayout={onLayout} accessibilityRole="tablist">
        {iosGlass ? <GlassFill /> : null}
        {slot > 0 ? (
          <Animated.View
            style={[
              styles.highlight,
              {
                width: slot,
                // Fades out over the raised centre button, which glows instead.
                opacity: centerIndex >= 0 ? position.interpolate({ inputRange: [centerIndex - 1, centerIndex - 0.5, centerIndex, centerIndex + 0.5, centerIndex + 1], outputRange: [1, 0.4, 0, 0.4, 1], extrapolate: "clamp" }) : 1,
                transform: [{ translateX: position.interpolate({ inputRange: [0, Math.max(1, count - 1)], outputRange: [0, slot * Math.max(1, count - 1)], extrapolate: "clamp" }) }],
              },
            ]}
          />
        ) : null}
        {state.routes.map((route, index) => {
          const focused = state.index === index;
          const options = descriptors[route.key]?.options;
          const key = tabKey(route.name);
          const label = SHORT_LABELS[key] ?? (typeof options?.title === "string" ? options.title : route.name);
          const [on, off] = ICONS[tabKey(route.name)] ?? ["ellipse", "ellipse-outline"];
          const onPress = () => {
            const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
            if (!focused && !event.defaultPrevented) {
              haptic.select();
              navigateToTab(route.key);
            }
          };
          if (key === CENTER_TAB) {
            return <CenterTab key={route.key} focused={focused} label={label} showLabel={showLabels} labelSize={labelSize} onPress={onPress} />;
          }
          if (key === "me") {
            return <ProfileTab key={route.key} focused={focused} showLabel={showLabels} labelSize={labelSize} onPress={onPress} />;
          }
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
              {showLabels ? (
                <AppText fixedSize variant="caption" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1} style={[styles.label, { fontSize: labelSize, lineHeight: labelSize + 3, color: focused ? colors.white : colors.silver }]}>
                  {label}
                </AppText>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Raised, glowing centre button for Itan Ilu Mi. */
function CenterTab({ focused, label, showLabel, labelSize, onPress }: { focused: boolean; label: string; showLabel: boolean; labelSize: number; onPress: () => void }) {
  const glow = useRef(new Animated.Value(focused ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(glow, { toValue: focused ? 1 : 0, duration: 260, useNativeDriver: true }).start();
  }, [focused, glow]);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected: focused }}
      accessibilityLabel="Itan Ilu Mi, my town's story"
      style={styles.centerItem}
      hitSlop={6}
    >
      <View style={styles.centerRaise}>
        <Animated.View style={[styles.centerGlow, { opacity: glow.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0.75] }), transform: [{ scale: glow.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] }) }] }]} />
        <LinearGradient colors={CENTER_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.centerButton, focused && styles.centerButtonOn]}>
          <Ionicons name={focused ? "book" : "book-outline"} size={22} color={colors.white} />
        </LinearGradient>
      </View>
      {showLabel ? (
        <AppText fixedSize variant="caption" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1} style={[styles.label, { fontSize: labelSize, lineHeight: labelSize + 3, color: focused ? CENTER_GLOW : colors.silver }]}>
          {label}
        </AppText>
      ) : null}
    </Pressable>
  );
}

/** Last section ("Me"): the member's photo (or a person icon for guests); profile and settings. */
function ProfileTab({ focused, showLabel, labelSize, onPress }: { focused: boolean; showLabel: boolean; labelSize: number; onPress: () => void }) {
  const session = useAuth((s) => s.session);
  const profile = useAuth((s) => s.profile);
  const uri = memberAvatarUrl(session, profile);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected: focused }}
      accessibilityLabel={session ? "Me: your profile and settings" : "Me: settings and sign in"}
      style={({ pressed }) => [styles.item, pressed && { opacity: 0.75 }]}
    >
      {session ? (
        <View style={styles.avatarRing}>
          <Avatar name={memberName(session, profile)} uri={uri} size={24} />
        </View>
      ) : (
        <Ionicons name={focused ? "person-circle" : "person-circle-outline"} size={23} color={focused ? colors.white : colors.silver} />
      )}
      {showLabel ? (
        <AppText fixedSize variant="caption" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1} style={[styles.label, { fontSize: labelSize, lineHeight: labelSize + 3, color: focused ? colors.white : colors.silver }]}>
          Me
        </AppText>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: spacing.sm },
  // Landscape: the dock stays at the bottom, centred and a little lower, so content keeps the height.
  wrapLandscape: { alignItems: "center" },
  bar: {
    height: TAB_BAR_HEIGHT,
    flexDirection: "row",
    backgroundColor: colors.midnight,
    borderRadius: radius.xl,
    padding: spacing.xs,
    overflow: "visible",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.16)",
    ...shadow.raised,
  },
  barLandscape: { height: 56, width: "100%", maxWidth: 620 },
  barGlass: { backgroundColor: "rgba(10,16,35,0.7)" },
  highlight: {
    position: "absolute",
    top: spacing.xs,
    bottom: spacing.xs,
    left: spacing.xs,
    borderRadius: radius.lg,
    backgroundColor: colors.royalSteel,
  },
  item: { flex: 1, alignItems: "center", justifyContent: "center", gap: 2, minWidth: 0, paddingHorizontal: 1 },
  centerItem: { flex: 1, alignItems: "center", justifyContent: "flex-end", paddingBottom: 2, gap: 2, minWidth: 0 },
  centerRaise: { marginTop: -26, alignItems: "center", justifyContent: "center" },
  centerGlow: { position: "absolute", width: 64, height: 64, borderRadius: 32, backgroundColor: CENTER_GLOW },
  centerButton: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", borderWidth: 3, borderColor: colors.midnight, ...shadow.raised },
  centerButtonOn: { borderColor: colors.white },
  label: { fontSize: 10, lineHeight: 13, fontWeight: "700" },
  avatarRing: { borderRadius: 14, borderWidth: 1.5, borderColor: colors.silver, padding: 1 },
});

/** Bottom padding for scrollable tab content: clears the dock (and the mini-player when it shows). */
export function useTabContentPadding(): number {
  const insets = useSafeAreaInsets();
  const miniVisible = useRadioStore((s) => s.started && !s.miniHidden);
  return Math.max(insets.bottom, spacing.sm) + TAB_BAR_HEIGHT + spacing.xl + (miniVisible ? 64 : 0);
}
