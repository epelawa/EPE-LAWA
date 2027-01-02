/**
 * The pointing tour overlay: dims the screen except a cut-out around the part
 * being explained, with a ring around it and a small tip bubble with an arrow.
 * "Next" (or tapping the highlighted part) moves on; "Back" returns to the
 * previous tip; "Skip" ends the tour; Android back ends it too. Steps whose
 * target is not on screen are skipped. Preview steps show a small animated
 * picture (a hand scrolling, swiping and tapping) in the middle of the screen.
 *
 * CoachTour also starts the app tour once ever: on Home, after the splash,
 * after the first-launch notifications popup and never over the update popup
 * or What's New.
 */
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Modal, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { StatusBar } from "expo-status-bar";
import { useSegments } from "expo-router";
import { colors, radius, shadow, spacing } from "../../theme";
import { AppText } from "../../components/ui/text";
import { Button } from "../../components/ui/button";
import { haptic } from "../../lib/haptics";
import { useReduceMotion } from "../../lib/motion";
import { useNotificationStore } from "../notifications/store";
import { useNavChrome } from "../navigation/nav-layout";
import { useAppUpdate } from "../app-update/store";
import { useLaunch } from "../../lib/launch";
import { arrowLeft, bubblePlacement, stepOrder, TOURS, usableRect, type Rect, type TourPreview, type TourTarget, type TourText } from "./steps";
// The animated previews load only when the guide runs (most launches never show it).
const loadPreviews = () => import("./previews");
const TourPreviewView = lazy(() => loadPreviews().then((m) => ({ default: m.TourPreviewView })));
/** Same height as previews.tsx PREVIEW_HEIGHT, so the card doesn't jump while it loads. */
const PREVIEW_SPACE = 200;
import { hasTarget, measureTarget, useTour } from "./store";

const START_DELAY_MS = 900;
const PAD = 6;
const ARROW = 14;
const BUBBLE_MAX = 340;
const DIM = "rgba(9, 16, 36, 0.72)";

/** The step meter: one small dot per step; the current one stretches into a pill. */
function Meter({ index, total }: { index: number; total: number }) {
  if (total <= 1) return null;
  return (
    <View style={styles.meter} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: Math.min(total, 12) }, (_, i) => (
        <View key={i} style={[styles.meterDot, i === index ? styles.meterOn : i < index ? styles.meterDone : null]} />
      ))}
    </View>
  );
}

type Shown =
  | { kind: "point"; rect: Rect; target: TourTarget; index: number; total: number }
  | { kind: "preview"; preview: TourPreview; index: number; total: number }
  | { kind: "text"; text: TourText; index: number; total: number };

function useAutoStart() {
  const segments = useSegments() as string[];
  const onHome = segments[0] === "(tabs)" && (segments[1] === undefined || segments[1] === "home");
  const loaded = useTour((s) => s.loaded);
  const active = useTour((s) => s.active);
  const notifications = useNotificationStore((s) => s.loaded && s.asked && !s.modalVisible);
  const updateShowing = useAppUpdate((s) => s.decision.kind !== "none");
  const whatsNewOpen = useLaunch((l) => l.whatsNewOpen);

  useEffect(() => {
    void useTour.getState().load();
  }, []);

  useEffect(() => {
    if (!loaded || active || !onHome || !notifications || updateShowing || whatsNewOpen) return;
    const timer = setTimeout(() => {
      if (!hasTarget("nav.pill") && !hasTarget("nav.rail")) return;
      useNavChrome.getState().setScrollHidden(false);
      useTour.getState().start("app");
    }, START_DELAY_MS);
    return () => clearTimeout(timer);
  }, [loaded, active, onHome, notifications, updateShowing, whatsNewOpen]);
}

export function CoachTour() {
  useAutoStart();
  const active = useTour((s) => s.active);
  const updateRequired = useAppUpdate((s) => s.decision.kind === "required");
  const screen = useWindowDimensions();
  const reduce = useReduceMotion();
  const [shown, setShown] = useState<Shown | null>(null);
  const [bubbleHeight, setBubbleHeight] = useState(150);
  const fade = useRef(new Animated.Value(0)).current;
  const lift = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;

  // The guide is starting: fetch the previews now so the first one is ready in time.
  useEffect(() => {
    if (active) void loadPreviews().catch(() => undefined);
  }, [active]);

  // A required update always wins: the tour steps aside.
  useEffect(() => {
    if (updateRequired && active) useTour.getState().end("interrupted");
  }, [updateRequired, active]);

  // Find the next step that has something on screen to point at.
  useEffect(() => {
    if (!active) {
      setShown(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      const steps = active.steps ?? (active.tour === "app" ? TOURS[active.tour] : []);
      // Forwards after Next, backwards after Back, skipping what is not on screen.
      for (const index of stepOrder(active.index, active.dir, steps.length)) {
        const step = steps[index];
        const settle = () => {
          if (index !== active.index) useTour.getState().goTo(index, active.dir);
        };
        if (step.preview) {
          settle();
          setShown({ kind: "preview", preview: step.preview, index, total: steps.length });
          AccessibilityInfo.announceForAccessibility(`${step.preview.title}. ${step.preview.body}`);
          return;
        }
        if (step.text) {
          settle();
          setShown({ kind: "text", text: step.text, index, total: steps.length });
          AccessibilityInfo.announceForAccessibility(`${step.text.title}. ${step.text.body}`);
          return;
        }
        for (const target of step.targets) {
          const rect = usableRect(await measureTarget(target.id), screen);
          if (cancelled) return;
          if (rect) {
            settle();
            setShown({ kind: "point", rect, target, index, total: steps.length });
            AccessibilityInfo.announceForAccessibility(`${target.title}. ${target.body}`);
            return;
          }
        }
      }
      if (cancelled) return;
      // Nothing earlier could be shown: stay where we were; nothing later: the tour is over.
      if (active.dir === -1) useTour.getState().goTo(active.index + 1, 1);
      else useTour.getState().end();
    })();
    return () => {
      cancelled = true;
    };
  }, [active, screen]);

  useEffect(() => {
    if (!shown) return;
    fade.setValue(0);
    lift.setValue(reduce ? 1 : 0);
    Animated.timing(fade, { toValue: 1, duration: reduce ? 0 : 180, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    if (!reduce) Animated.timing(lift, { toValue: 1, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    if (reduce) return;
    const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1400, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [shown, reduce, fade, lift, pulse]);

  if (!active || !shown) return null;

  // Entrance for the tip bubble and preview card: fade plus a small rise.
  const bubbleLift = { opacity: fade, transform: [{ scale: lift.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }, { translateY: lift.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] };
  const { index, total } = shown;
  const last = index >= total - 1;
  const next = () => {
    haptic.select();
    useTour.getState().next();
  };
  const back = () => {
    haptic.select();
    useTour.getState().back();
  };
  const skip = () => useTour.getState().skip();
  const actions = (
    <View style={styles.actions}>
      {last ? <View style={styles.flex} /> : <Button label="Skip" variant="ghost" size="sm" onPress={skip} accessibilityLabel="Skip tour" />}
      <View style={styles.actionsEnd}>
        {index > 0 ? <Button label="Back" variant="secondary" size="sm" icon="arrow-back" onPress={back} /> : null}
        <Button label={last ? "Done" : "Next"} size="sm" icon={last ? "checkmark" : "arrow-forward"} onPress={next} />
      </View>
    </View>
  );

  if (shown.kind === "preview" || shown.kind === "text") {
    const cardWidth = Math.min(BUBBLE_MAX + 20, screen.width - spacing.lg * 2);
    const previewWidth = cardWidth - spacing.lg * 2;
    const title = shown.kind === "preview" ? shown.preview.title : shown.text.title;
    const body = shown.kind === "preview" ? shown.preview.body : shown.text.body;
    return (
      <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={skip}>
        <StatusBar style="light" hidden={false} />
        <Animated.View style={[StyleSheet.absoluteFill, styles.center, { opacity: fade }]}>
          <Pressable style={[StyleSheet.absoluteFill, styles.dimFull]} onPress={next} accessible={false} />
          <Animated.View style={[styles.bubble, styles.previewCard, bubbleLift, { width: cardWidth, maxHeight: screen.height - spacing.xl * 2 }]} accessibilityViewIsModal>
            {shown.kind === "preview" ? <Suspense fallback={<View style={{ height: PREVIEW_SPACE }} />}>
              <TourPreviewView key={shown.preview.kind} kind={shown.preview.kind} width={previewWidth} reduce={reduce} />
            </Suspense> : null}
            <View style={[styles.countRow, styles.previewCount]}>
              <Meter index={index} total={total} />
              <AppText variant="caption" tone="accent">{`${index + 1} of ${total}`}</AppText>
            </View>
            <AppText variant="subtitle" accessibilityRole="header">{title}</AppText>
            <AppText variant="small" tone="muted">{body}</AppText>
            {actions}
          </Animated.View>
        </Animated.View>
      </Modal>
    );
  }

  const { rect, target } = shown;
  const hole = { x: rect.x - PAD, y: rect.y - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 };
  const holeRadius = Math.min(hole.height / 2, radius.xl);
  const bubbleWidth = Math.min(BUBBLE_MAX, screen.width - spacing.lg * 2);
  const place = bubblePlacement(hole, screen, bubbleHeight);
  const beside = place.side === "right";
  const bubbleLeft = beside
    ? Math.min(hole.x + hole.width + spacing.md, screen.width - spacing.lg - bubbleWidth)
    : Math.min(Math.max(spacing.lg, rect.x + rect.width / 2 - bubbleWidth / 2), screen.width - spacing.lg - bubbleWidth);
  const arrowX = arrowLeft(hole, bubbleLeft, bubbleWidth, ARROW);
  const ringScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.14] });
  const ringOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.8, 0] });

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={skip}>
      <StatusBar style="light" hidden={false} />
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: fade }]}>
        {/* Four dim panels around the cut-out. */}
        <Pressable style={[styles.dim, { left: 0, top: 0, right: 0, height: Math.max(0, hole.y) }]} onPress={next} accessible={false} />
        <Pressable style={[styles.dim, { left: 0, top: hole.y + hole.height, right: 0, bottom: 0 }]} onPress={next} accessible={false} />
        <Pressable style={[styles.dim, { left: 0, top: hole.y, width: Math.max(0, hole.x), height: hole.height }]} onPress={next} accessible={false} />
        <Pressable style={[styles.dim, { left: hole.x + hole.width, top: hole.y, right: 0, height: hole.height }]} onPress={next} accessible={false} />
        {/* The highlighted part: a ring (and a soft pulse) the person can tap to continue. */}
        <Pressable onPress={next} accessible={false} style={[styles.ring, { left: hole.x, top: hole.y, width: hole.width, height: hole.height, borderRadius: holeRadius }]} />
        {reduce ? null : (
          <Animated.View pointerEvents="none" style={[styles.pulse, { left: hole.x, top: hole.y, width: hole.width, height: hole.height, borderRadius: holeRadius, opacity: ringOpacity, transform: [{ scale: ringScale }] }]} />
        )}

        <Animated.View
          style={[styles.bubble, bubbleLift, { left: bubbleLeft, top: place.top, width: bubbleWidth }]}
          onLayout={(event) => setBubbleHeight(Math.ceil(event.nativeEvent.layout.height))}
          accessibilityViewIsModal
        >
          {beside ? null : <View style={[styles.arrow, place.side === "below" ? styles.arrowTop : styles.arrowBottom, { left: arrowX }]} />}
          <View style={styles.countRow}>
            <Meter index={index} total={total} />
            <AppText variant="caption" tone="accent">{`${index + 1} of ${total}`}</AppText>
          </View>
          <AppText variant="subtitle" accessibilityRole="header">{target.title}</AppText>
          <AppText variant="small" tone="muted">{target.body}</AppText>
          {actions}
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  dim: { position: "absolute", backgroundColor: DIM },
  ring: { position: "absolute", borderWidth: 2, borderColor: colors.white, shadowColor: colors.iceBlue, shadowOpacity: 0.6, shadowRadius: 12, shadowOffset: { width: 0, height: 0 } },
  pulse: { position: "absolute", borderWidth: 3, borderColor: colors.iceBlue },
  bubble: { position: "absolute", backgroundColor: colors.surface, borderRadius: radius.xl, padding: spacing.lg, gap: spacing.xs, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, ...shadow.raised },
  arrow: { position: "absolute", width: ARROW, height: ARROW, backgroundColor: colors.surface, transform: [{ rotate: "45deg" }] },
  arrowTop: { top: -ARROW / 2 },
  arrowBottom: { bottom: -ARROW / 2 },
  actions: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm, marginTop: spacing.sm },
  actionsEnd: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  center: { alignItems: "center", justifyContent: "center" },
  dimFull: { backgroundColor: DIM },
  previewCard: { position: "relative" },
  countRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  meter: { flexDirection: "row", alignItems: "center", gap: 5, flex: 1 },
  meterDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.hairline },
  meterDone: { backgroundColor: colors.silver },
  meterOn: { width: 18, backgroundColor: colors.cobalt },
  previewCount: { marginTop: spacing.sm },
});
