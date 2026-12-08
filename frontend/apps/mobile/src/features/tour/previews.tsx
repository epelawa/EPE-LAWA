/**
 * Animated previews for the app tour (owner brief, turn 114): a small picture
 * of a screen with a hand that scrolls, swipes and taps, looping smoothly.
 * Built from plain views (no images, no new fonts) and native-driver
 * animations only. With "reduce motion" on, each preview is a still picture
 * with the hand resting on the part being explained.
 *
 * The pictures are illustrations: no real stories, businesses or people. The
 * radio station names are the real ones from the Radio screen.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing, tileGradients } from "../../theme";
import { STATIONS } from "../radio/stations";
import type { PreviewKind } from "./steps";

export const PREVIEW_HEIGHT = 200;
const BAR = 30;
const ease = Easing.inOut(Easing.cubic);

const play = (animation: Animated.CompositeAnimation) => new Promise<void>((resolve) => animation.start(() => resolve()));
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const to = (value: Animated.Value, toValue: number, duration: number) => Animated.timing(value, { toValue, duration, easing: ease, useNativeDriver: true });

/** Runs `script` over and over while the preview is on screen (never when motion is reduced). */
function useLoop(script: (alive: () => boolean) => Promise<void>, reduce: boolean) {
  const ref = useRef(script);
  ref.current = script;
  useEffect(() => {
    if (reduce) return undefined;
    let alive = true;
    const isAlive = () => alive;
    void (async () => {
      while (alive) {
        await ref.current(isAlive);
        if (alive) await wait(400);
      }
    })();
    return () => {
      alive = false;
    };
  }, [reduce]);
}

type HandValues = { x: Animated.Value; y: Animated.Value; press: Animated.Value; opacity: Animated.Value };

function useHand(x: number, y: number, visible: boolean): HandValues {
  return useRef({ x: new Animated.Value(x), y: new Animated.Value(y), press: new Animated.Value(0), opacity: new Animated.Value(visible ? 1 : 0) }).current;
}

const tap = (hand: HandValues) => play(Animated.sequence([to(hand.press, 1, 130), to(hand.press, 0, 220)]));
const moveHand = (hand: HandValues, x: number, y: number, duration: number) => play(Animated.parallel([to(hand.x, x, duration), to(hand.y, y, duration)]));

/** The hand: its fingertip sits exactly on (x, y); a soft ring shows each tap. */
function Hand({ hand }: { hand: HandValues }) {
  const scale = hand.press.interpolate({ inputRange: [0, 1], outputRange: [1, 0.84] });
  const ring = hand.press.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] });
  return (
    <Animated.View pointerEvents="none" style={[styles.hand, { opacity: hand.opacity, transform: [{ translateX: hand.x }, { translateY: hand.y }] }]}>
      <Animated.View style={[styles.ripple, { opacity: hand.press, transform: [{ scale: ring }] }]} />
      <Animated.Text allowFontScaling={false} style={[styles.handGlyph, { transform: [{ scale }] }]}>👆</Animated.Text>
    </Animated.View>
  );
}

function Mini({ children, style, bold, color }: { children: ReactNode; style?: object; bold?: boolean; color?: string }) {
  return (
    <Text allowFontScaling={false} numberOfLines={1} style={[styles.mini, bold ? styles.miniBold : null, color ? { color } : null, style]}>
      {children}
    </Text>
  );
}

function Frame({ width, title, children, label }: { width: number; title?: string; children: ReactNode; label: string }) {
  return (
    <View style={[styles.frame, { width }]} accessible accessibilityRole="image" accessibilityLabel={label}>
      {title ? (
        <View style={styles.bar}>
          <Mini bold color={colors.white}>{title}</Mini>
        </View>
      ) : null}
      {children}
    </View>
  );
}

const Line = ({ w, dark }: { w: number | `${number}%`; dark?: boolean }) => <View style={[styles.line, { width: w }, dark ? styles.lineDark : null]} />;

// ---- News: a hand scrolls through stories, then taps one ------------------

const ROW = 46;
const THUMBS = [tileGradients.blue[0], tileGradients.teal[0], tileGradients.orange[0], tileGradients.purple[0], tileGradients.green[0], tileGradients.indigo[0], colors.cobalt, tileGradients.blue[0]];

function NewsPreview({ width, reduce }: { width: number; reduce: boolean }) {
  const list = useRef(new Animated.Value(0)).current;
  const startX = width * 0.66;
  const startY = PREVIEW_HEIGHT - 26;
  const hand = useHand(reduce ? width * 0.5 : startX, reduce ? BAR + ROW * 1.5 : startY, reduce);
  useLoop(async (alive) => {
    for (const target of [-ROW * 2, -ROW * 4]) {
      hand.x.setValue(startX);
      hand.y.setValue(startY);
      await play(to(hand.opacity, 1, 160));
      if (!alive()) return;
      await play(Animated.parallel([to(hand.y, startY - ROW * 2.2, 850), to(list, target, 850)]));
      await play(to(hand.opacity, 0, 160));
      await wait(380);
      if (!alive()) return;
    }
    hand.x.setValue(width * 0.5);
    hand.y.setValue(BAR + ROW * 1.5);
    await play(to(hand.opacity, 1, 160));
    await tap(hand);
    await wait(500);
    await play(Animated.parallel([to(hand.opacity, 0, 200), to(list, 0, 600)]));
  }, reduce);
  return (
    <Frame width={width} title="News" label="Animation: a hand scrolls through news stories and taps one to read it.">
      <View style={[styles.clip, { top: BAR }]}>
        <Animated.View style={{ transform: [{ translateY: list }] }}>
          {THUMBS.map((tint, index) => (
            <View key={index} style={styles.story}>
              <View style={[styles.thumb, { backgroundColor: tint, opacity: 0.75 }]} />
              <View style={styles.storyText}>
                <Line w="88%" dark />
                <Line w={index % 2 ? "62%" : "48%"} />
              </View>
            </View>
          ))}
        </Animated.View>
      </View>
      <Hand hand={hand} />
    </Frame>
  );
}

// ---- Swipe: a hand swipes between sections ------------------------------

const PAGES = [
  { title: "Home", tint: colors.cloud },
  { title: "News", tint: colors.white },
  { title: "Square", tint: colors.mist },
];

function SwipePreview({ width, reduce }: { width: number; reduce: boolean }) {
  const row = useRef(new Animated.Value(0)).current;
  const y = PREVIEW_HEIGHT * 0.55;
  const hand = useHand(width * 0.72, y, reduce);
  const position = useRef(0);
  useLoop(async (alive) => {
    for (const page of [1, 2, 1, 0]) {
      const left = page > position.current;
      const from = left ? width * 0.78 : width * 0.22;
      const end = left ? width * 0.22 : width * 0.78;
      hand.x.setValue(from);
      hand.y.setValue(y);
      await play(to(hand.opacity, 1, 140));
      if (!alive()) return;
      await play(Animated.parallel([to(hand.x, end, 650), to(row, -page * width, 650)]));
      position.current = page;
      await play(to(hand.opacity, 0, 140));
      await wait(520);
      if (!alive()) return;
    }
  }, reduce);
  return (
    <Frame width={width} label="Animation: a hand swipes left and right to move between the Home, News and Square sections.">
      <View style={styles.clip}>
        <Animated.View style={[styles.pages, { width: width * PAGES.length, transform: [{ translateX: row }] }]}>
          {PAGES.map((page) => (
            <View key={page.title} style={[styles.page, { width, backgroundColor: page.tint }]}>
              <View style={styles.pageChip}>
                <Mini bold color={colors.white}>{page.title}</Mini>
              </View>
              <View style={styles.pageHero} />
              <Line w="80%" dark />
              <Line w="55%" />
              <Line w="68%" />
            </View>
          ))}
        </Animated.View>
      </View>
      <View style={styles.dots} pointerEvents="none">
        {PAGES.map((page, index) => (
          <Animated.View
            key={page.title}
            style={[styles.dot, { opacity: row.interpolate({ inputRange: [-(index + 1) * width, -index * width, -(index - 1) * width], outputRange: [0.3, 1, 0.3], extrapolate: "clamp" }) }]}
          />
        ))}
      </View>
      <View style={styles.swipeLabel} pointerEvents="none">
        <Ionicons name="chevron-back" size={12} color={colors.white} />
        <Mini bold color={colors.white}>Swipe</Mini>
        <Ionicons name="chevron-forward" size={12} color={colors.white} />
      </View>
      <Hand hand={hand} />
    </Frame>
  );
}

// ---- Radio: a hand taps a station, then switches to another --------------

const PLAYER_TOP = BAR + 8;
const LIST_TOP = PLAYER_TOP + 62;
const STATION_ROW = 34;

function RadioPreview({ width, reduce }: { width: number; reduce: boolean }) {
  const [current, setCurrent] = useState(0);
  const beat = useRef(new Animated.Value(0)).current;
  const rowY = (index: number) => LIST_TOP + index * STATION_ROW + 15;
  const hand = useHand(width * 0.72, reduce ? rowY(1) : PREVIEW_HEIGHT - 8, true);
  useEffect(() => {
    if (reduce) return undefined;
    const loop = Animated.loop(Animated.sequence([to(beat, 1, 380), to(beat, 0, 380)]));
    loop.start();
    return () => loop.stop();
  }, [reduce, beat]);
  useLoop(async (alive) => {
    for (const next of [1, 2, 0]) {
      await moveHand(hand, width * 0.72, rowY(next), 600);
      if (!alive()) return;
      await tap(hand);
      setCurrent(next);
      await wait(1100);
      if (!alive()) return;
    }
  }, reduce);
  const station = STATIONS[current] ?? STATIONS[0];
  return (
    <Frame width={width} title="Radio" label="Animation: a hand taps a radio station to listen, then taps another to switch.">
      <View style={[styles.player, { top: PLAYER_TOP }]}>
        <View style={styles.playButton}>
          <Ionicons name="pause" size={16} color={colors.white} />
        </View>
        <View style={styles.flex}>
          <Mini bold>{station.name}</Mini>
          <Mini color={colors.inkMuted}>{`${station.frequency} · Playing`}</Mini>
        </View>
        <View style={styles.bars}>
          {[0.5, 1, 0.7, 0.85].map((size, index) => (
            <Animated.View
              key={index}
              style={[styles.eqBar, { transform: [{ scaleY: reduce ? size : beat.interpolate({ inputRange: [0, 1], outputRange: index % 2 ? [1, 0.35] : [0.35, size] }) }] }]}
            />
          ))}
        </View>
      </View>
      {STATIONS.map((item, index) => {
        const selected = index === current;
        return (
          <View key={item.id} style={[styles.station, { top: LIST_TOP + index * STATION_ROW }, selected ? styles.stationOn : null]}>
            <Ionicons name={selected ? "volume-high" : "radio-outline"} size={14} color={selected ? colors.royalSteel : colors.inkMuted} />
            <Mini bold={selected} style={styles.flex}>{item.name}</Mini>
            <Mini color={colors.inkMuted}>{item.frequency}</Mini>
          </View>
        );
      })}
      <Hand hand={hand} />
    </Frame>
  );
}

// ---- Business page: a hand taps Message, then Directions ------------------

const HEAD = 64;
const BUTTONS_TOP = HEAD + 10;
const PANEL_TOP = BUTTONS_TOP + 42;

function BusinessPreview({ width, reduce }: { width: number; reduce: boolean }) {
  const [phase, setPhase] = useState<"about" | "chat" | "route">("about");
  const panel = useRef(new Animated.Value(1)).current;
  const buttonWidth = (width - spacing.md * 3) / 2;
  const messageX = spacing.md + buttonWidth / 2;
  const directionsX = spacing.md * 2 + buttonWidth * 1.5;
  const buttonY = BUTTONS_TOP + 16;
  const hand = useHand(reduce ? messageX : width * 0.5, reduce ? buttonY : PREVIEW_HEIGHT - 8, true);
  const show = async (next: "about" | "chat" | "route") => {
    await play(to(panel, 0, 160));
    setPhase(next);
    await play(to(panel, 1, 220));
  };
  useLoop(async (alive) => {
    await moveHand(hand, messageX, buttonY, 650);
    if (!alive()) return;
    await tap(hand);
    await show("chat");
    await wait(1500);
    if (!alive()) return;
    await moveHand(hand, directionsX, buttonY, 550);
    await tap(hand);
    await show("route");
    await wait(1600);
    if (!alive()) return;
    await Promise.all([show("about"), moveHand(hand, width * 0.5, PREVIEW_HEIGHT - 8, 600)]);
    await wait(500);
  }, reduce);
  return (
    <Frame width={width} label="Animation: on a business page a hand taps Message to chat with the owner, then Directions to see the way there.">
      <View style={styles.bizHead}>
        <View style={styles.logo}>
          <Ionicons name="storefront" size={18} color={colors.royalSteel} />
        </View>
        <View style={styles.flex}>
          <View style={[styles.line, styles.lineLight, { width: "70%", height: 8 }]} />
          <View style={styles.openNow}>
            <View style={styles.greenDot} />
            <Mini color={colors.white}>Open now</Mini>
          </View>
        </View>
      </View>
      <View style={[styles.bizButtons, { top: BUTTONS_TOP }]}>
        <View style={[styles.bizButton, styles.bizButtonSecondary, { width: buttonWidth }]}>
          <Ionicons name="chatbubble-ellipses-outline" size={13} color={colors.royalSteel} />
          <Mini bold color={colors.royalSteel}>Message</Mini>
        </View>
        <View style={[styles.bizButton, styles.bizButtonPrimary, { width: buttonWidth }]}>
          <Ionicons name="navigate" size={13} color={colors.white} />
          <Mini bold color={colors.white}>Directions</Mini>
        </View>
      </View>
      <Animated.View style={[styles.panel, { top: PANEL_TOP, opacity: panel }]}>
        {phase === "about" ? (
          <>
            <Line w="40%" dark />
            <Line w="92%" />
            <Line w="78%" />
          </>
        ) : phase === "chat" ? (
          <>
            <Mini color={colors.inkMuted}>Chat with the owner</Mini>
            <View style={styles.bubbleOut}>
              <Mini color={colors.white}>Hello, are you open today?</Mini>
            </View>
            <View style={styles.typing}>
              {[0, 1, 2].map((dot) => <View key={dot} style={styles.typingDot} />)}
            </View>
          </>
        ) : (
          <View style={styles.route}>
            <View style={styles.youDot} />
            {[0, 1, 2, 3, 4, 5].map((step) => <View key={step} style={styles.routeDot} />)}
            <Ionicons name="location" size={18} color={colors.danger} />
            <Mini bold style={styles.routeText}>Map AI: the way there</Mini>
          </View>
        )}
      </Animated.View>
      <Hand hand={hand} />
    </Frame>
  );
}

export function TourPreviewView({ kind, width, reduce }: { kind: PreviewKind; width: number; reduce: boolean }) {
  switch (kind) {
    case "news":
      return <NewsPreview width={width} reduce={reduce} />;
    case "swipe":
      return <SwipePreview width={width} reduce={reduce} />;
    case "radio":
      return <RadioPreview width={width} reduce={reduce} />;
    case "business":
      return <BusinessPreview width={width} reduce={reduce} />;
  }
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  frame: { height: PREVIEW_HEIGHT, borderRadius: radius.md, overflow: "hidden", backgroundColor: colors.cloud, borderWidth: 1, borderColor: colors.hairline },
  bar: { height: BAR, backgroundColor: colors.navy, justifyContent: "center", paddingHorizontal: spacing.md },
  clip: { position: "absolute", left: 0, right: 0, bottom: 0, top: 0, overflow: "hidden" },
  mini: { fontSize: 11, lineHeight: 15, color: colors.ink },
  miniBold: { fontWeight: "700" },
  line: { height: 6, borderRadius: 3, backgroundColor: colors.silver, opacity: 0.55 },
  lineDark: { backgroundColor: colors.inkSoft, opacity: 0.6 },
  lineLight: { backgroundColor: colors.surface, opacity: 0.85 },
  hand: { position: "absolute", left: -20, top: -4, width: 40, height: 46, alignItems: "center" },
  handGlyph: { fontSize: 32, lineHeight: 42, textShadowColor: "rgba(0,0,0,0.35)", textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } },
  ripple: { position: "absolute", left: 7, top: -9, width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: colors.white, backgroundColor: "rgba(255,255,255,0.35)" },
  story: { height: ROW, flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.md, marginTop: 0, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline, backgroundColor: colors.surface },
  storyText: { flex: 1, gap: 6 },
  thumb: { width: 34, height: 34, borderRadius: 8 },
  pages: { flexDirection: "row", height: "100%" },
  page: { height: "100%", padding: spacing.md, gap: 8 },
  pageChip: { alignSelf: "flex-start", backgroundColor: colors.accentFill, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  pageHero: { height: 64, borderRadius: radius.sm, backgroundColor: colors.iceBlue, opacity: 0.7 },
  dots: { position: "absolute", bottom: 34, left: 0, right: 0, flexDirection: "row", justifyContent: "center", gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.navy },
  swipeLabel: { position: "absolute", bottom: 8, alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 2, backgroundColor: colors.navy, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  player: { position: "absolute", left: spacing.md, right: spacing.md, height: 52, borderRadius: radius.sm, backgroundColor: colors.surface, flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.sm },
  playButton: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.accentFill, alignItems: "center", justifyContent: "center" },
  bars: { flexDirection: "row", alignItems: "flex-end", gap: 2, height: 18 },
  eqBar: { width: 3, height: 18, borderRadius: 2, backgroundColor: colors.accentFill },
  station: { position: "absolute", left: spacing.md, right: spacing.md, height: 30, borderRadius: radius.sm, flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.sm },
  stationOn: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.iceBlue },
  bizHead: { height: HEAD, backgroundColor: colors.navy, flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.md },
  logo: { width: 38, height: 38, borderRadius: 10, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },
  openNow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 6 },
  greenDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.success },
  bizButtons: { position: "absolute", left: spacing.md, right: spacing.md, flexDirection: "row", gap: spacing.md },
  bizButton: { height: 32, borderRadius: radius.sm, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4 },
  bizButtonSecondary: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.iceBlue },
  bizButtonPrimary: { backgroundColor: colors.accentFill },
  panel: { position: "absolute", left: spacing.md, right: spacing.md, bottom: spacing.md, borderRadius: radius.sm, backgroundColor: colors.surface, padding: spacing.sm, gap: 6 },
  bubbleOut: { alignSelf: "flex-end", backgroundColor: colors.accentFill, borderRadius: 12, borderBottomRightRadius: 4, paddingHorizontal: 10, paddingVertical: 5 },
  typing: { flexDirection: "row", gap: 3, backgroundColor: colors.cloud, alignSelf: "flex-start", borderRadius: 10, paddingHorizontal: 8, paddingVertical: 6 },
  typingDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.inkMuted },
  route: { flex: 1, flexDirection: "row", alignItems: "center", gap: 5, flexWrap: "wrap" },
  youDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.badgeFill, borderWidth: 2, borderColor: colors.white },
  routeDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.accentFill },
  routeText: { width: "100%" },
});
