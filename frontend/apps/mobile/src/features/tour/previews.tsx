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

// ---- Chat: messages arrive, a hand sends, then long-presses to react -------

const COMPOSER = 34;
const REACTIONS = ["👍", "❤️", "😂", "🙏"];
const REACTION_W = 28;
const INCOMING_Y = BAR + 8 + 11;

function ChatPreview({ width, reduce }: { width: number; reduce: boolean }) {
  const [sent, setSent] = useState(reduce ? 2 : 0);
  const [reaction, setReaction] = useState<string | null>(reduce ? "❤️" : null);
  const picker = useRef(new Animated.Value(0)).current;
  const sendX = width - spacing.md - 13;
  const sendY = PREVIEW_HEIGHT - COMPOSER / 2;
  const heartX = spacing.md + 6 + REACTION_W * 1.5;
  const pickerY = INCOMING_Y + 30;
  const hand = useHand(reduce ? spacing.md + 60 : width * 0.5, reduce ? INCOMING_Y : PREVIEW_HEIGHT + 20, true);
  useLoop(async (alive) => {
    setSent(0);
    setReaction(null);
    await moveHand(hand, sendX, sendY, 650);
    if (!alive()) return;
    await tap(hand);
    setSent(1);
    await wait(650);
    await tap(hand);
    setSent(2);
    await wait(700);
    if (!alive()) return;
    await moveHand(hand, spacing.md + 60, INCOMING_Y, 600);
    // A long press: the finger stays down, then the reactions appear.
    await play(to(hand.press, 1, 160));
    await wait(420);
    await play(Animated.parallel([to(hand.press, 0, 160), to(picker, 1, 200)]));
    if (!alive()) return;
    await moveHand(hand, heartX, pickerY, 420);
    await tap(hand);
    setReaction("❤️");
    await play(to(picker, 0, 180));
    await wait(1500);
    if (!alive()) return;
    await moveHand(hand, width * 0.5, PREVIEW_HEIGHT + 20, 500);
  }, reduce);
  return (
    <Frame width={width} title="General Group" label="Animation: in a chat a hand sends a message and a photo, then long-presses a message and reacts with a heart.">
      <View style={[styles.chatList, { top: BAR + 8, bottom: COMPOSER + 6 }]}>
        <View style={styles.bubbleIn}>
          <Mini>Good morning, everyone!</Mini>
        </View>
        {reaction ? (
          <View style={styles.reactionChip}>
            <Mini>{`${reaction} 1`}</Mini>
          </View>
        ) : null}
        {sent >= 1 ? (
          <View style={styles.bubbleOut}>
            <Mini color={colors.white}>Morning! See you at the market.</Mini>
          </View>
        ) : null}
        {sent >= 2 ? (
          <View style={styles.photoOut}>
            <Ionicons name="image" size={18} color={colors.white} />
          </View>
        ) : null}
      </View>
      <Animated.View pointerEvents="none" style={[styles.reactionBar, { top: pickerY - 14, opacity: picker }]}>
        {REACTIONS.map((emoji) => (
          <Text key={emoji} allowFontScaling={false} style={styles.reactionGlyph}>{emoji}</Text>
        ))}
      </Animated.View>
      <View style={styles.composer}>
        <Ionicons name="happy-outline" size={15} color={colors.inkMuted} />
        <View style={styles.composerField}>
          <Mini color={colors.inkMuted}>Message</Mini>
        </View>
        <View style={styles.sendButton}>
          <Ionicons name="send" size={12} color={colors.white} />
        </View>
      </View>
      <Hand hand={hand} />
    </Frame>
  );
}

// ---- Stores: a hand fills a basket, then checks out on WhatsApp ------------

const PRODUCTS = [
  { price: 1500, tint: tileGradients.orange[0] },
  { price: 4000, tint: tileGradients.teal[0] },
  { price: 2500, tint: tileGradients.purple[0] },
  { price: 3000, tint: tileGradients.green[0] },
];
const TILE_H = 58;
const BASKET = 38;
const naira = (amount: number) => `₦${String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;

function StoresPreview({ width, reduce }: { width: number; reduce: boolean }) {
  const [picked, setPicked] = useState<number[]>(reduce ? [0, 3] : []);
  const [sent, setSent] = useState(false);
  const done = useRef(new Animated.Value(0)).current;
  const tileW = (width - spacing.md * 2 - spacing.sm) / 2;
  const tileX = (index: number) => spacing.md + (index % 2) * (tileW + spacing.sm);
  const tileY = (index: number) => BAR + 6 + Math.floor(index / 2) * (TILE_H + 6);
  const plus = (index: number) => ({ x: tileX(index) + tileW - 14, y: tileY(index) + TILE_H - 14 });
  const checkout = { x: width - spacing.md - 44, y: PREVIEW_HEIGHT - BASKET / 2 - 4 };
  const hand = useHand(reduce ? checkout.x : width * 0.5, reduce ? checkout.y : PREVIEW_HEIGHT + 20, true);
  useLoop(async (alive) => {
    setPicked([]);
    setSent(false);
    for (const index of [0, 3]) {
      const point = plus(index);
      await moveHand(hand, point.x, point.y, 600);
      if (!alive()) return;
      await tap(hand);
      setPicked((current) => [...current, index]);
      await wait(350);
    }
    await moveHand(hand, checkout.x, checkout.y, 600);
    if (!alive()) return;
    await tap(hand);
    setSent(true);
    await play(to(done, 1, 220));
    await wait(1500);
    if (!alive()) return;
    await Promise.all([play(to(done, 0, 200)), moveHand(hand, width * 0.5, PREVIEW_HEIGHT + 20, 500)]);
  }, reduce);
  const total = picked.reduce((sum, index) => sum + PRODUCTS[index].price, 0);
  return (
    <Frame width={width} title="Store" label="Animation: in a store a hand adds two products to the basket, then taps WhatsApp to send the order to the seller.">
      {PRODUCTS.map((product, index) => {
        const chosen = picked.includes(index);
        return (
          <View key={index} style={[styles.tile, { left: tileX(index), top: tileY(index), width: tileW, height: TILE_H }, chosen ? styles.tileOn : null]}>
            <View style={[styles.tilePhoto, { backgroundColor: product.tint }]} />
            <View style={styles.flex}>
              <Line w="80%" dark />
              <Mini bold style={styles.tilePrice}>{naira(product.price)}</Mini>
            </View>
            <View style={[styles.plus, chosen ? styles.plusOn : null]}>
              <Ionicons name={chosen ? "checkmark" : "add"} size={12} color={colors.white} />
            </View>
          </View>
        );
      })}
      <View style={styles.basket}>
        <Ionicons name="basket-outline" size={15} color={colors.white} />
        <Mini bold color={colors.white} style={styles.flex}>{picked.length ? `${picked.length} · ${naira(total)}` : "Basket"}</Mini>
        <View style={styles.whatsapp}>
          <Ionicons name="logo-whatsapp" size={12} color={colors.white} />
          <Mini bold color={colors.white}>WhatsApp</Mini>
        </View>
      </View>
      <Animated.View pointerEvents="none" style={[styles.toast, { opacity: done }]}>
        <Ionicons name="checkmark-circle" size={14} color={colors.success} />
        <Mini bold>{sent ? "Order sent to the seller" : " "}</Mini>
      </Animated.View>
      <Hand hand={hand} />
    </Frame>
  );
}

// ---- Everyday help: weather, emergency numbers and Live --------------------

const HELP = [
  { key: "weather", label: "Weather", icon: "partly-sunny" as const, tint: tileGradients.blue[0] },
  { key: "emergency", label: "Emergency", icon: "medkit" as const, tint: colors.danger },
  { key: "live", label: "Live", icon: "videocam" as const, tint: tileGradients.purple[0] },
];
const HELP_TOP = BAR + 10;
const HELP_H = 54;

function HelpPreview({ width, reduce }: { width: number; reduce: boolean }) {
  const [open, setOpen] = useState(reduce ? 1 : 0);
  const panel = useRef(new Animated.Value(1)).current;
  const tileW = (width - spacing.md * 2 - spacing.sm * 2) / 3;
  const centre = (index: number) => spacing.md + index * (tileW + spacing.sm) + tileW / 2;
  const hand = useHand(reduce ? centre(1) : width * 0.5, reduce ? HELP_TOP + HELP_H / 2 : PREVIEW_HEIGHT + 20, true);
  useLoop(async (alive) => {
    for (const index of [0, 1, 2]) {
      await moveHand(hand, centre(index), HELP_TOP + HELP_H / 2, 600);
      if (!alive()) return;
      await tap(hand);
      await play(to(panel, 0, 140));
      setOpen(index);
      await play(to(panel, 1, 220));
      await wait(1300);
      if (!alive()) return;
    }
    await moveHand(hand, width * 0.5, PREVIEW_HEIGHT + 20, 500);
  }, reduce);
  const shown = HELP[open]?.key ?? "weather";
  return (
    <Frame width={width} title="Everyday help" label="Animation: a hand taps Weather to see the forecast, Emergency to call 112 or 767, and Live to watch broadcasts.">
      {HELP.map((item, index) => (
        <View key={item.key} style={[styles.helpTile, { left: spacing.md + index * (tileW + spacing.sm), width: tileW }, open === index ? styles.helpTileOn : null]}>
          <View style={[styles.helpIcon, { backgroundColor: item.tint }]}>
            <Ionicons name={item.icon} size={14} color={colors.white} />
          </View>
          <Mini bold>{item.label}</Mini>
        </View>
      ))}
      <Animated.View style={[styles.panel, { top: HELP_TOP + HELP_H + 10, opacity: panel }]}>
        {shown === "weather" ? (
          <View style={styles.hours}>
            {["9am", "12pm", "3pm", "6pm"].map((hour, index) => (
              <View key={hour} style={styles.hour}>
                <Mini color={colors.inkMuted}>{hour}</Mini>
                <Ionicons name={index === 3 ? "rainy-outline" : "sunny-outline"} size={15} color={index === 3 ? colors.royalSteel : colors.warning} />
                <Mini bold>{`${29 + (index % 3)}°`}</Mini>
              </View>
            ))}
          </View>
        ) : shown === "emergency" ? (
          <View style={styles.calls}>
            {["112", "767"].map((number) => (
              <View key={number} style={styles.callButton}>
                <Ionicons name="call" size={12} color={colors.white} />
                <Mini bold color={colors.white}>{`Call ${number}`}</Mini>
              </View>
            ))}
          </View>
        ) : (
          <View style={styles.liveRow}>
            <View style={styles.liveBadge}>
              <Mini bold color={colors.white}>LIVE</Mini>
            </View>
            <View style={styles.flex}>
              <Line w="85%" dark />
              <Line w="55%" />
            </View>
          </View>
        )}
      </Animated.View>
      <Hand hand={hand} />
    </Frame>
  );
}

// ---- Settings: a hand turns on dark mode, Data Saver and the app lock --------

const SETTINGS = [
  { label: "Dark mode", icon: "moon-outline" as const },
  { label: "Data Saver", icon: "leaf-outline" as const },
  { label: "App lock", icon: "lock-closed-outline" as const },
];
const SETTING_ROW = 44;
const TRACK_W = 32;
const KNOB = 14;

function SettingsPreview({ width, reduce }: { width: number; reduce: boolean }) {
  const switches = useRef(SETTINGS.map(() => new Animated.Value(reduce ? 1 : 0))).current;
  const rowY = (index: number) => BAR + 10 + index * SETTING_ROW + SETTING_ROW / 2 - 4;
  const switchX = width - spacing.md - spacing.sm - TRACK_W / 2;
  const hand = useHand(reduce ? switchX : width * 0.5, reduce ? rowY(0) : PREVIEW_HEIGHT + 20, true);
  useLoop(async (alive) => {
    for (const [index, value] of switches.entries()) {
      await moveHand(hand, switchX, rowY(index), 550);
      if (!alive()) return;
      await tap(hand);
      await play(to(value, 1, 240));
      await wait(380);
    }
    await wait(1000);
    if (!alive()) return;
    await Promise.all([play(Animated.parallel(switches.map((value) => to(value, 0, 300)))), moveHand(hand, width * 0.5, PREVIEW_HEIGHT + 20, 500)]);
  }, reduce);
  return (
    <Frame width={width} title="Settings" label="Animation: in Settings a hand turns on dark mode, Data Saver and the app lock.">
      {SETTINGS.map((item, index) => (
        <View key={item.label} style={[styles.settingRow, { top: BAR + 10 + index * SETTING_ROW }]}>
          <Ionicons name={item.icon} size={15} color={colors.royalSteel} />
          <Mini bold style={styles.flex}>{item.label}</Mini>
          <View style={styles.track}>
            <Animated.View style={[styles.trackOn, { opacity: switches[index] }]} />
            <Animated.View style={[styles.knob, { transform: [{ translateX: switches[index].interpolate({ inputRange: [0, 1], outputRange: [2, TRACK_W - KNOB - 2] }) }] }]} />
          </View>
        </View>
      ))}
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
    case "chat":
      return <ChatPreview width={width} reduce={reduce} />;
    case "stores":
      return <StoresPreview width={width} reduce={reduce} />;
    case "help":
      return <HelpPreview width={width} reduce={reduce} />;
    case "settings":
      return <SettingsPreview width={width} reduce={reduce} />;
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
  chatList: { position: "absolute", left: spacing.md, right: spacing.md, gap: 6 },
  bubbleIn: { alignSelf: "flex-start", backgroundColor: colors.surface, borderRadius: 12, borderBottomLeftRadius: 4, paddingHorizontal: 10, paddingVertical: 4, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  reactionChip: { alignSelf: "flex-start", marginTop: -4, backgroundColor: colors.surface, borderRadius: 999, paddingHorizontal: 6, borderWidth: 1, borderColor: colors.iceBlue },
  photoOut: { alignSelf: "flex-end", width: 70, height: 36, borderRadius: 10, backgroundColor: tileGradients.teal[0], alignItems: "center", justifyContent: "center" },
  reactionBar: { position: "absolute", left: spacing.md, flexDirection: "row", paddingHorizontal: 6, height: 28, alignItems: "center", borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.hairline },
  reactionGlyph: { width: REACTION_W, textAlign: "center", fontSize: 16, lineHeight: 22 },
  composer: { position: "absolute", left: 0, right: 0, bottom: 0, height: COMPOSER, flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.md, backgroundColor: colors.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  composerField: { flex: 1, height: 22, borderRadius: 11, backgroundColor: colors.cloud, justifyContent: "center", paddingHorizontal: 10 },
  sendButton: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.accentFill, alignItems: "center", justifyContent: "center" },
  tile: { position: "absolute", flexDirection: "row", alignItems: "center", gap: 6, padding: 6, borderRadius: radius.sm, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.hairline },
  tileOn: { borderColor: colors.iceBlue },
  tilePhoto: { width: 34, height: 34, borderRadius: 8, opacity: 0.8 },
  tilePrice: { marginTop: 6 },
  plus: { position: "absolute", right: 4, bottom: 4, width: 20, height: 20, borderRadius: 10, backgroundColor: colors.accentFill, alignItems: "center", justifyContent: "center" },
  plusOn: { backgroundColor: colors.success },
  basket: { position: "absolute", left: spacing.md, right: spacing.md, bottom: 4, height: BASKET - 6, borderRadius: radius.sm, backgroundColor: colors.navy, flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingLeft: spacing.sm, paddingRight: 4 },
  whatsapp: { flexDirection: "row", alignItems: "center", gap: 3, height: 24, borderRadius: 8, paddingHorizontal: 8, backgroundColor: colors.success },
  toast: { position: "absolute", alignSelf: "center", top: BAR + 54, flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: colors.surface, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, borderWidth: 1, borderColor: colors.hairline },
  helpTile: { position: "absolute", top: HELP_TOP, height: HELP_H, borderRadius: radius.sm, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.hairline, alignItems: "center", justifyContent: "center", gap: 4 },
  helpTileOn: { borderColor: colors.iceBlue },
  helpIcon: { width: 24, height: 24, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  hours: { flexDirection: "row", justifyContent: "space-between" },
  hour: { alignItems: "center", gap: 2 },
  calls: { flexDirection: "row", gap: spacing.sm },
  callButton: { flex: 1, height: 30, borderRadius: radius.sm, backgroundColor: colors.danger, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4 },
  liveRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  liveBadge: { backgroundColor: colors.danger, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  settingRow: { position: "absolute", left: spacing.md, right: spacing.md, height: SETTING_ROW - 6, flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.sm, borderRadius: radius.sm, backgroundColor: colors.surface },
  track: { width: TRACK_W, height: 18, borderRadius: 9, backgroundColor: colors.silver, justifyContent: "center", overflow: "hidden" },
  trackOn: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: colors.success },
  knob: { width: KNOB, height: KNOB, borderRadius: KNOB / 2, backgroundColor: colors.white },
});
