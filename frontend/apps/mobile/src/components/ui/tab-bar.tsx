import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, Platform, Pressable, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router, type Href } from "expo-router";
import type { MaterialTopTabBarProps } from "expo-router/js-top-tabs";
import { colors, radius, shadow, spacing } from "../../theme";
import { AppText } from "./text";
import { isActive, useRadioStore } from "../../features/radio/store";
import { useGestures } from "../../features/gestures/store";
import { useKeyboardOpen } from "../../lib/keyboard";
import { useReduceMotion } from "../../lib/motion";
import { useJourney } from "../../features/journey/store";
import { Avatar } from "./avatar";
import { CountBadge } from "./count-badge";
import { Sheet } from "./sheet";
import { memberAvatarUrl, memberName, useAuth } from "../../stores/auth";
import { haptic } from "../../lib/haptics";
import { GlassFill, useReduceTransparency } from "./glass";
import { useAdminMode } from "../../features/admin/mode";
import { useUnreadAdminCount, useUnreadCount } from "../../features/notifications/unread";
import { useUnreadChats } from "../../features/chat/hooks";
import { badgeText } from "../../features/chat/format";
import { useTourTarget } from "../../features/tour/store";
import { TourSpot } from "../../features/tour/spot";
import { NAV, SECTION_LABELS, activeWidth, labelFont, useNavChrome, useNavLayout, type NavLayout, type SectionKey } from "../../features/navigation/nav-layout";

export type BottomTabBarProps = MaterialTopTabBarProps;

/** Height of the floating bar itself (without the safe-area gap). */
export const TAB_BAR_HEIGHT = NAV.height;

const LOGO = require("../../../assets/brand-logo.png");

/** [active, inactive] icons. Itan Ilu Mi is a normal tab: only its book icon differs. */
const ICONS: Record<string, [keyof typeof Ionicons.glyphMap, keyof typeof Ionicons.glyphMap]> = {
  home: ["home", "home-outline"],
  news: ["newspaper", "newspaper-outline"],
  square: ["chatbubbles", "chatbubbles-outline"],
  itan: ["book", "book-outline"],
  discover: ["compass", "compass-outline"],
  radio: ["radio", "radio-outline"],
  me: ["person-circle", "person-circle-outline"],
};

const MOVE_MS = 250;
const FALLBACK_ICONS: [keyof typeof Ionicons.glyphMap, keyof typeof Ionicons.glyphMap] = ["ellipse", "ellipse-outline"];
const MORE_ICONS: [keyof typeof Ionicons.glyphMap, keyof typeof Ionicons.glyphMap] = ["grid", "grid-outline"];

type PillItem = {
  key: string;
  section: SectionKey | "more";
  icons: [keyof typeof Ionicons.glyphMap, keyof typeof Ionicons.glyphMap];
  /** Pager index of the section (-1 for More). */
  index: number;
};

/**
 * Expo Router names a tab folder's screen "home/index" (not "home"), so the
 * icon lookup uses the folder name. Without this every tab fell back to the
 * placeholder dot.
 */
export function tabKey(routeName: string): string {
  return routeName.split("/").find((segment) => segment in ICONS) ?? routeName;
}

/**
 * The adaptive bottom navigation (§18): a floating dark-navy pill with side
 * margins and the sections that fit, plus Me as its own round button to the
 * right. Only the active tab shows its label, in a lighter-blue pill that
 * slides and resizes (~250 ms, ease-out; a fade when Reduce motion is on);
 * the others are outline icons. Sections that do not fit go in More, which
 * takes the icon, label and highlight of a section opened from it. On tablets
 * and short landscape screens the same items stand in a side rail.
 * The bar hides for the keyboard, full-screen views, Live and journeys, and
 * while scrolling down a long list (back on scroll up).
 */
export function TabBar({ state, emitter, navigateToTab, position }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const layout = useNavLayout();
  const reduce = useReduceMotion();
  const reduceTransparency = useReduceTransparency();
  const keyboard = useKeyboardOpen();
  const journey = useJourney((j) => j.phase === "active" || j.phase === "routing");
  const chromeHidden = useNavChrome((c) => Object.keys(c.hiddenBy).length > 0);
  const scrollHidden = useNavChrome((c) => c.scrollHidden);
  const fullScreenVideo = useGestures((g) => Boolean(g.locks.video));
  const [moreOpen, setMoreOpen] = useState(false);
  const iosGlass = Platform.OS === "ios" && !reduceTransparency;
  // Unread messages (muted and archived chats excluded) on Square, the same badge as
  // each chat row in the inbox. If Square sits inside More, More carries the badge.
  const chatUnread = useUnreadChats();
  const badges: Partial<Record<string, number>> = { square: chatUnread };
  if ((layout.more as string[]).includes("square")) badges.more = chatUnread;

  const routeByKey = useMemo(() => new Map(state.routes.map((route) => [tabKey(route.name), route])), [state.routes]);
  const activeKey = tabKey(state.routes[state.index]?.name ?? "home");
  const activeInMore = (layout.more as string[]).includes(activeKey);
  const routeKeys = state.routes.map((route) => route.key);
  const currentIndex = state.index;

  // Sub-tab swipes past the first/last tab continue here, in the visible order (no wrap-around).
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

  // A new section always starts with the bar showing.
  useEffect(() => { useNavChrome.getState().setScrollHidden(false); }, [activeKey]);

  const go = (key: string) => {
    const route = routeByKey.get(key);
    if (!route) return;
    const focused = state.routes[state.index]?.key === route.key;
    const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
    if (!focused && !event.defaultPrevented) {
      haptic.select();
      navigateToTab(route.key);
    }
  };

  const hidden = keyboard || journey || chromeHidden || scrollHidden || fullScreenVideo;
  // The pointing tour explains the bar (or the side rail on wide screens).
  const railTarget = useTourTarget("nav.rail");
  const slide = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(slide, { toValue: hidden ? 1 : 0, duration: reduce ? 0 : 200, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [hidden, reduce, slide]);

  if (layout.mode === "rail") {
    return (
      <Animated.View
        pointerEvents={hidden ? "none" : "box-none"}
        style={[styles.railWrap, { paddingTop: insets.top + spacing.md, paddingBottom: Math.max(insets.bottom, spacing.md), paddingLeft: insets.left, width: NAV.railWidth + insets.left, opacity: slide.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}
      >
        <View {...railTarget} style={[styles.rail, iosGlass && styles.barGlass]} accessibilityRole="tablist">
          {iosGlass ? <GlassFill /> : null}
          {layout.pill.map((key) => (
            <TourSpot key={key} id={`nav.${key}`}>
              <RailItem sectionKey={key} focused={activeKey === key} onPress={() => go(key)} badge={badges[key]} />
            </TourSpot>
          ))}
          {layout.more.length ? (
            <TourSpot id="nav.more">
              <RailItem sectionKey={activeInMore ? (activeKey as SectionKey) : "more"} focused={activeInMore} onPress={() => setMoreOpen(true)} radioDot={layout.more.includes("radio")} badge={badges.more} />
            </TourSpot>
          ) : null}
          <View style={styles.flex} />
          <MeButton focused={activeKey === "me"} size={52} onPress={() => go("me")} />
        </View>
        <MoreSheet visible={moreOpen} sections={layout.more} activeKey={activeKey} badges={badges} onClose={() => setMoreOpen(false)} onOpen={(key) => { setMoreOpen(false); go(key); }} />
      </Animated.View>
    );
  }

  const items: PillItem[] = [
    ...layout.pill.flatMap((key) => {
      const route = routeByKey.get(key);
      return route ? [{ key, section: key as SectionKey | "more", icons: ICONS[tabKey(route.name)] ?? FALLBACK_ICONS, index: state.routes.indexOf(route) }] : [];
    }),
    ...(layout.more.length ? [{ key: "more", section: (activeInMore ? activeKey : "more") as SectionKey | "more", icons: activeInMore ? ICONS[activeKey] ?? MORE_ICONS : MORE_ICONS, index: -1 }] : []),
  ];
  const activeSlot = activeInMore ? "more" : activeKey;

  return (
    <Animated.View
      pointerEvents={hidden ? "none" : "box-none"}
      style={[styles.wrap, { gap: layout.geometry.meGap, paddingBottom: Math.max(insets.bottom, spacing.sm), paddingLeft: layout.geometry.sideMargin + insets.left, paddingRight: layout.geometry.sideMargin + insets.right, transform: [{ translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [0, NAV.height + Math.max(insets.bottom, spacing.sm) + spacing.md] }) }] }]}
    >
      <Pill
        items={items}
        activeSlot={activeSlot}
        width={layout.pillWidth}
        layout={layout}
        position={position}
        reduce={reduce}
        glass={iosGlass}
        radioDot={layout.more.includes("radio")}
        badges={badges}
        onPress={(key) => (key === "more" ? setMoreOpen(true) : go(key))}
        onLongPress={(key) => { const route = routeByKey.get(key); if (route) emitter.emit({ type: "tabLongPress", target: route.key }); }}
      />
      <MeButton focused={activeKey === "me"} size={layout.geometry.meSize} onPress={() => go("me")} />
      <MoreSheet visible={moreOpen} sections={layout.more} activeKey={activeKey} badges={badges} onClose={() => setMoreOpen(false)} onOpen={(key) => { setMoreOpen(false); go(key); }} />
    </Animated.View>
  );
}

/**
 * The navy pill: outline icons, with the active one widened to show its label
 * over the lighter-blue highlight. Widths always add up to the pill, so the
 * active tab's growth and the others' shrink animate together (~250 ms,
 * ease-out) and the highlight slides and resizes with them. Reduce motion:
 * no sliding, the highlight fades to its new place.
 */
function Pill({ items, activeSlot, width, layout, position, reduce, glass, radioDot, badges, onPress, onLongPress }: {
  items: PillItem[];
  position: BottomTabBarProps["position"];
  activeSlot: string;
  width: number;
  layout: NavLayout;
  reduce: boolean;
  glass: boolean;
  radioDot: boolean;
  badges: Partial<Record<string, number>>;
  onPress: (key: string) => void;
  onLongPress: (key: string) => void;
}) {
  const { geometry, textScale } = layout;
  const inner = Math.max(0, width - geometry.pillPadding * 2);
  const activeIndex = Math.max(0, items.findIndex((item) => item.key === activeSlot));
  const activeItem = items[activeIndex];
  const n = items.length;
  const wide = Math.min(inner - NAV.minTarget * Math.max(0, n - 1), Math.max(NAV.minTarget, activeWidth(activeItem ? labelFor(activeItem.section) : "", textScale, geometry)));
  const slot = n > 1 ? (inner - wide) / (n - 1) : inner;
  const targets = items.map((item, index) => (index === activeIndex ? wide : slot));

  // One animated width per tab (kept across renders by key).
  const widths = useRef(new Map<string, Animated.Value>()).current;
  for (const [index, item] of items.entries()) if (!widths.has(item.key)) widths.set(item.key, new Animated.Value(targets[index]));
  const fade = useRef(new Animated.Value(1)).current;
  // Stable indicator coordinates are independent of the selected tab's width
  // object. Switching that object/sum during render made the highlight jump to
  // the new slot before the widths had even started their transition.
  const targetLeft = geometry.pillPadding + targets.slice(0, activeIndex).reduce((sum, value) => sum + value, 0);
  const targetWidth = targets[activeIndex] ?? 0;
  const highlightLeft = useRef(new Animated.Value(targetLeft)).current;
  const highlightWidth = useRef(new Animated.Value(targetWidth)).current;
  const signature = `${items.map((item) => item.key).join("|")}:${activeIndex}:${Math.round(inner)}:${Math.round(wide)}`;
  const previous = useRef<string | null>(null);
  useEffect(() => {
    const first = previous.current === null || previous.current.split(":")[0] !== signature.split(":")[0] || inner === 0;
    previous.current = signature;
    const values = [...items.map((item) => widths.get(item.key)!), highlightLeft, highlightWidth];
    const destinations = [...targets, targetLeft, targetWidth];
    if (first) {
      values.forEach((value, index) => value.setValue(destinations[index]));
      fade.setValue(1);
      return;
    }
    if (reduce) {
      Animated.timing(fade, { toValue: 0, duration: 90, useNativeDriver: false }).start(({ finished }) => {
        if (!finished) return;
        values.forEach((value, index) => value.setValue(destinations[index]));
        Animated.timing(fade, { toValue: 1, duration: 140, useNativeDriver: false }).start();
      });
      return () => fade.stopAnimation();
    }
    fade.setValue(1);
    const animation = Animated.parallel(values.map((value, index) => Animated.timing(value, { toValue: destinations[index], duration: MOVE_MS, easing: Easing.out(Easing.cubic), useNativeDriver: false })));
    animation.start();
    // A rapid tap/rotation starts from the displayed frame, never an old callback.
    return () => animation.stop();
  }, [signature, reduce]); // eslint-disable-line react-hooks/exhaustive-deps

  const values = items.map((item) => widths.get(item.key)!);
  const font = labelFont(geometry, textScale);
  const itemHeight = NAV.height - geometry.pillPadding * 2;
  const pillTarget = useTourTarget("nav.pill");

  return (
    <View {...pillTarget} style={[styles.pill, { width, paddingHorizontal: geometry.pillPadding }, glass && styles.barGlass]} accessibilityRole="tablist">
      {glass ? <GlassFill /> : null}
      {inner > 0 ? <Animated.View style={[styles.highlight, { top: geometry.pillPadding, bottom: geometry.pillPadding, borderRadius: itemHeight / 2, left: highlightLeft, width: highlightWidth, opacity: fade }]} /> : null}
      <View style={[styles.row, { height: itemHeight }]}>
        {items.map((item, index) => {
          const focused = index === activeIndex;
          const [on, off] = item.icons;
          const text = labelFor(item.section);
          // While a swipe is in progress the icons brighten as the finger nears them.
          const follow = item.index >= 0 && !focused
            ? position.interpolate({ inputRange: [item.index - 1, item.index, item.index + 1], outputRange: [0.75, 1, 0.75], extrapolate: "clamp" })
            : 1;
          return (
            <Animated.View key={item.key} style={{ width: values[index], height: itemHeight }}>
              <TourSpot id={`nav.${item.key}`} style={styles.fill}>
              <Pressable
                onPress={() => onPress(item.key)}
                onLongPress={() => onLongPress(item.key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: focused }}
                accessibilityLabel={withUnread(item.key === "more" ? (focused ? `More: ${text}` : "More sections") : text, badges[item.key])}
                style={[styles.item, { flexDirection: geometry.stacked ? "column" : "row", gap: geometry.stacked ? 1 : 6 }]}
              >
                <Animated.View style={{ opacity: follow }}>
                  <Ionicons name={focused ? on : off} size={geometry.iconSize} color={focused ? colors.white : colors.silver} />
                  {item.key === "more" && radioDot ? <RadioDot /> : null}
                  <ChatBadge count={badges[item.key]} />
                </Animated.View>
                {focused ? (
                  <AppText fixedSize variant="caption" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1} style={[styles.label, { fontSize: font, lineHeight: Math.ceil(font * 1.25) }]}>
                    {text}
                  </AppText>
                ) : null}
              </Pressable>
              </TourSpot>
            </Animated.View>
          );
        })}
      </View>
    </View>
  );
}

function labelFor(section: SectionKey | "more"): string {
  return section === "more" ? "More" : SECTION_LABELS[section];
}

/** Adds "N unread messages" to a tab's spoken name when it carries a badge. */
function withUnread(label: string, count: number | undefined): string {
  return count && count > 0 ? `${label}, ${count} unread ${count === 1 ? "message" : "messages"}` : label;
}

/** Unread messages on Square: the inbox's own badge (cobalt, white count, 99+), pinned to the icon. */
function ChatBadge({ count }: { count: number | undefined }) {
  if (!count || count <= 0) return null;
  const label = badgeText(count);
  return (
    <View style={[styles.chatBadge, label.length > 1 && styles.chatBadgeWide]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <AppText fixedSize variant="caption" maxFontSizeMultiplier={1} style={styles.chatBadgeText}>{label}</AppText>
    </View>
  );
}

/** A small live dot on More while the radio plays and Radio sits inside More. */
function RadioDot() {
  const playing = useRadioStore((s) => isActive(s.status));
  if (!playing) return null;
  return <View style={styles.radioDot} accessibilityElementsHidden />;
}

/** Me: the member's photo (or the EPE LAWA logo for guests), outside the pill, with the unread badges. */
function MeButton({ focused, size, onPress }: { focused: boolean; size: number; onPress: () => void }) {
  const session = useAuth((s) => s.session);
  const profile = useAuth((s) => s.profile);
  const admin = useAdminMode((s) => s.userId === (session?.user.id ?? null) && s.access === "yes");
  const unread = useUnreadCount();
  const adminUnread = useUnreadAdminCount(admin);
  const uri = memberAvatarUrl(session, profile);
  const label = [session ? "Me: your profile and settings" : "Me: settings and sign in", unread > 0 ? `${unread} unread notifications` : null, adminUnread > 0 ? `${adminUnread} admin alerts` : null].filter(Boolean).join(". ");
  return (
    <TourSpot id="nav.me">
    <Pressable
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected: focused }}
      accessibilityLabel={label}
      hitSlop={4}
      style={({ pressed }) => [styles.me, { width: size, height: size, borderRadius: size / 2 }, focused && styles.meOn, pressed && styles.pressed]}
    >
      {session ? (
        <Avatar name={memberName(session, profile)} uri={uri} size={size - 12} />
      ) : (
        <Image source={LOGO} style={{ width: size - 20, height: size - 20 }} contentFit="contain" accessibilityIgnoresInvertColors />
      )}
      <CountBadge count={unread} border={colors.midnight} style={styles.meBadge} />
      {admin && adminUnread > 0 ? <CountBadge count={adminUnread} border={colors.midnight} style={[styles.meAdminBadge]} /> : null}
    </Pressable>
    </TourSpot>
  );
}

function RailItem({ sectionKey, focused, onPress, radioDot, badge }: { sectionKey: SectionKey | "more"; focused: boolean; onPress: () => void; radioDot?: boolean; badge?: number }) {
  const [on, off] = sectionKey === "more" ? (["grid", "grid-outline"] as const) : ICONS[sectionKey];
  const text = labelFor(sectionKey);
  return (
    <Pressable onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: focused }} accessibilityLabel={withUnread(text, badge)} style={[styles.railItem, focused && styles.railItemOn]}>
      <View>
        <Ionicons name={focused ? on : off} size={22} color={focused ? colors.white : colors.silver} />
        {radioDot ? <RadioDot /> : null}
        <ChatBadge count={badge} />
      </View>
      <AppText fixedSize variant="caption" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1} style={[styles.label, { color: focused ? colors.white : colors.silver, fontSize: 10, lineHeight: 13 }]}>
        {text}
      </AppText>
    </Pressable>
  );
}

/** More: the sections that did not fit, plus quick settings. */
function MoreSheet({ visible, sections, activeKey, badges, onClose, onOpen }: { visible: boolean; sections: SectionKey[]; activeKey: string; badges: Partial<Record<string, number>>; onClose: () => void; onOpen: (key: SectionKey) => void }) {
  const playing = useRadioStore((s) => isActive(s.status));
  const shortcut = (href: string) => { onClose(); router.push(href as Href); };
  return (
    <Sheet visible={visible} onClose={onClose} title="More">
      <View style={styles.grid}>
        {sections.map((key) => {
          const focused = key === activeKey;
          return (
            <Pressable key={key} onPress={() => onOpen(key)} accessibilityRole="button" accessibilityState={{ selected: focused }} accessibilityLabel={withUnread(SECTION_LABELS[key], badges[key])} style={({ pressed }) => [styles.tile, focused && styles.tileOn, pressed && styles.pressed]}>
              <View>
                <Ionicons name={focused ? ICONS[key][0] : ICONS[key][1]} size={26} color={focused ? colors.white : colors.royalSteel} />
                <ChatBadge count={badges[key]} />
              </View>
              <AppText variant="small" style={[styles.tileLabel, focused && { color: colors.white }]} numberOfLines={1}>{SECTION_LABELS[key]}</AppText>
              {key === "radio" && playing ? <AppText variant="caption" tone={focused ? "inverse" : "accent"}>Playing</AppText> : null}
            </Pressable>
          );
        })}
      </View>
      <View style={styles.shortcuts}>
        <Shortcut icon="apps-outline" label="Customize the bottom bar" onPress={() => shortcut("/settings-navigation")} />
        <Shortcut icon="bag-handle-outline" label="Stores" onPress={() => shortcut("/stores")} />
        <Shortcut icon="storefront-outline" label="Your store" onPress={() => shortcut("/my-store")} />
        <Shortcut icon="notifications-outline" label="Notifications" onPress={() => shortcut("/notifications")} />
        <Shortcut icon="settings-outline" label="Account and settings" onPress={() => shortcut("/account")} />
      </View>
    </Sheet>
  );
}

function Shortcut({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [styles.shortcut, pressed && styles.pressed]}>
      <Ionicons name={icon} size={18} color={colors.royalSteel} />
      <AppText variant="body" style={styles.flex}>{label}</AppText>
      <Ionicons name="chevron-forward" size={16} color={colors.silver} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  wrap: { position: "absolute", left: 0, right: 0, bottom: 0, flexDirection: "row", alignItems: "center" },
  pill: {
    height: NAV.height,
    justifyContent: "center",
    backgroundColor: colors.midnight,
    borderRadius: NAV.height / 2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.16)",
    ...shadow.raised,
  },
  barGlass: { backgroundColor: "rgba(10,16,35,0.7)", overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center" },
  highlight: { position: "absolute", backgroundColor: colors.accentFill },
  item: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", paddingHorizontal: 4, overflow: "hidden" },
  label: { color: colors.white, fontWeight: "700", flexShrink: 1 },
  chatBadge: { minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: "center", justifyContent: "center", backgroundColor: colors.badgeFill, borderWidth: 1.5, borderColor: colors.midnight, position: "absolute", top: -7, right: -11 },
  chatBadgeWide: { minWidth: 24 },
  chatBadgeText: { color: colors.white, fontSize: 10, lineHeight: 12, fontWeight: "800" },
  radioDot: { position: "absolute", top: -2, right: -4, width: 8, height: 8, borderRadius: 4, backgroundColor: colors.live, borderWidth: 1.5, borderColor: colors.midnight },
  me: { backgroundColor: colors.midnight, alignItems: "center", justifyContent: "center", borderWidth: StyleSheet.hairlineWidth, borderColor: "rgba(255,255,255,0.16)", ...shadow.raised },
  meOn: { backgroundColor: colors.accentFill },
  meBadge: { position: "absolute", top: -2, right: -2 },
  meAdminBadge: { position: "absolute", bottom: -2, right: -2, backgroundColor: colors.warningFill },
  pressed: { opacity: 0.8 },
  flex: { flex: 1 },
  railWrap: { position: "absolute", left: 0, top: 0, bottom: 0, paddingRight: spacing.xs },
  rail: { flex: 1, width: NAV.railWidth - spacing.sm, marginLeft: spacing.xs, alignItems: "center", gap: spacing.xs, paddingVertical: spacing.sm, backgroundColor: colors.midnight, borderRadius: radius.xl, ...shadow.raised },
  railItem: { width: NAV.railWidth - spacing.lg, minHeight: 52, borderRadius: radius.lg, alignItems: "center", justifyContent: "center", gap: 2 },
  railItemOn: { backgroundColor: colors.accentFill },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  tile: { flexGrow: 1, flexBasis: "30%", minHeight: 88, borderRadius: radius.lg, backgroundColor: colors.cloud, alignItems: "center", justifyContent: "center", gap: 4, padding: spacing.sm },
  tileOn: { backgroundColor: colors.accentFill },
  tileLabel: { fontWeight: "700" },
  shortcuts: { marginTop: spacing.md, gap: spacing.xs },
  shortcut: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 48, paddingHorizontal: spacing.sm, borderRadius: radius.md },
});

/** Bottom padding for scrollable tab content: clears the bar (and the mini-player when it shows). */
export function useTabContentPadding(): number {
  const insets = useSafeAreaInsets();
  const layout = useNavLayout();
  const miniVisible = useRadioStore((s) => s.started && !s.miniHidden);
  const bar = layout.mode === "rail" ? 0 : NAV.height + spacing.sm;
  return Math.max(insets.bottom, spacing.sm) + bar + spacing.xl + (miniVisible ? 64 : 0);
}
