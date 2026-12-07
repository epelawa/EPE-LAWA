/**
 * Swipe between the tabs / chips inside a section (WhatsApp / Telegram style).
 *
 * - The content follows the finger; it snaps to the next tab past 30% of the width
 *   or on a fast flick, with a light-bounce spring (a fade with Reduce motion).
 * - A mostly vertical gesture always scrolls (fails after 14 dp of vertical travel).
 * - Past the first / last tab it continues to the neighbouring main section
 *   (`section`), or hands over to an outer level (`onEdge`); otherwise it bounces.
 * - Touches starting in the 20 dp edge margins are left to the system back gesture.
 * - Paused while the keyboard is open (text entry) and when Settings > Gestures >
 *   "Swipe between tabs inside sections" is off. Every tab stays tappable, so
 *   screen-reader users always have a tap alternative.
 * - `dirty`: unsaved edits on this tab; leaving asks first.
 * - While focused with `section`, it takes the section-pager lock so only one
 *   level reacts to the same swipe.
 */
import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { ScrollView } from "./scroll";
import { Chip } from "./chip";
import { confirmDialog } from "./dialog";
import { spacing } from "../../theme";
import { useReduceMotion, SNAP_SPRING } from "../../lib/motion";
import { useKeyboardOpen } from "../../lib/keyboard";
import { goToNeighbourSection, swipeSnapHaptic, useGestures, useSectionSwipeGuard } from "../../features/gestures/store";

export const EDGE_MARGIN = 20;
const ACTIVATE_X = 22;
const FAIL_Y = 14;
const SNAP_FRACTION = 0.3;
const FLICK_VELOCITY = 800;

export function SubTabSwipe({
  index,
  count,
  onChange,
  section = false,
  enabled = true,
  dirty = false,
  onEdge,
  grow = true,
  style,
  header,
  children,
}: {
  index: number;
  count: number;
  onChange: (next: number) => void;
  /** This screen is a main section: past the ends, continue to the neighbouring section. */
  section?: boolean;
  enabled?: boolean;
  /** Unsaved edits on this tab: a swipe away asks first. */
  dirty?: boolean;
  /** Past the first / last tab, hand over to an outer level; return false to bounce. */
  onEdge?: (dir: -1 | 1) => boolean;
  /** False inside a scroll view (the block takes its natural height). */
  grow?: boolean;
  style?: StyleProp<ViewStyle>;
  /** Fixed above the sliding content (tab chips, search). */
  header?: ReactNode;
  children: ReactNode;
}) {
  const subTabs = useGestures((g) => g.subTabs);
  const keyboard = useKeyboardOpen();
  const reduce = useReduceMotion();
  const width = useSharedValue(0);
  const x = useSharedValue(0);
  const fade = useSharedValue(1);
  const latest = useRef({ index, count, onChange, section, dirty, onEdge });
  latest.current = { index, count, onChange, section, dirty, onEdge };
  const handsOver = section || Boolean(onEdge);
  const active = enabled && subTabs && !keyboard && count > 0;

  // One level per swipe: while this section's sub-tabs are on screen, they own it
  // (the pager moves only through the hand-over at the ends).
  useFocusEffect(
    useCallback(() => {
      if (!section || !active) return;
      useGestures.getState().lock("subtabs");
      return () => useGestures.getState().unlock("subtabs");
    }, [section, active]),
  );

  const leaveOk = useCallback(async () => {
    if (!latest.current.dirty) return true;
    return confirmDialog({ title: "Leave without saving?", message: "Your changes on this tab have not been saved.", confirmLabel: "Leave", cancelLabel: "Stay", destructive: true });
  }, []);

  const settle = useCallback(() => {
    x.value = withSpring(0, SNAP_SPRING);
    fade.value = withTiming(1, { duration: 160 });
  }, [x, fade]);

  const commit = useCallback(async (dir: number) => {
    const { index: current, count: total, onChange: change, section: inSection, onEdge: edge } = latest.current;
    const next = current + dir;
    if (next >= 0 && next < total) {
      if (!(await leaveOk())) {
        settle();
        return;
      }
      swipeSnapHaptic();
      change(next);
      // Slide the new tab in from the side it came from.
      x.value = reduce ? 0 : dir * width.value * 0.35;
      fade.value = reduce ? 0 : 0.6;
      settle();
      return;
    }
    if (!(inSection || edge) || !(await leaveOk())) {
      settle();
      return;
    }
    const step = dir < 0 ? -1 : 1;
    const moved = edge ? edge(step) : goToNeighbourSection(step);
    if (moved) swipeSnapHaptic();
    settle();
  }, [leaveOk, reduce, settle, width, x, fade]);

  const pan = Gesture.Pan()
    .enabled(active)
    .activeOffsetX([-ACTIVATE_X, ACTIVATE_X])
    .failOffsetY([-FAIL_Y, FAIL_Y])
    .hitSlop({ left: -EDGE_MARGIN, right: -EDGE_MARGIN })
    .onUpdate((event) => {
      "worklet";
      // Plain values captured at render (the gesture is rebuilt every render).
      const atStart = index === 0 && event.translationX > 0;
      const atEnd = index >= count - 1 && event.translationX < 0;
      // Rubber band at the ends (a small bounce) unless the swipe hands over.
      const resist = (atStart || atEnd) ? (handsOver ? 0.35 : 0.15) : 1;
      if (reduce) {
        fade.value = 1 - Math.min(0.5, Math.abs(event.translationX) / Math.max(1, width.value));
      } else {
        x.value = event.translationX * resist;
      }
    })
    .onEnd((event) => {
      "worklet";
      const w = Math.max(1, width.value);
      const passed = Math.abs(event.translationX) > w * SNAP_FRACTION || Math.abs(event.velocityX) > FLICK_VELOCITY;
      if (passed && Math.sign(event.translationX) === Math.sign(event.velocityX || event.translationX)) {
        const dir = event.translationX < 0 ? 1 : -1;
        runOnJS(commit)(dir);
      } else {
        x.value = withSpring(0, SNAP_SPRING);
        fade.value = withTiming(1, { duration: 160 });
      }
    });

  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }], opacity: fade.value }));
  const onLayout = (event: LayoutChangeEvent) => {
    width.value = event.nativeEvent.layout.width;
  };

  return (
    <GestureDetector gesture={pan}>
      <View style={[grow && styles.fill, style]} onLayout={onLayout} collapsable={false}>
        {header}
        <Animated.View style={[grow && styles.fill, slide]}>{children}</Animated.View>
      </View>
    </GestureDetector>
  );
}

export type SwipeChip = { key: string; label: string; icon?: keyof typeof Ionicons.glyphMap };

/** Horizontal chip rail for the sub-tabs; keeps the active chip in view as you swipe. */
export function SwipeChipRow({
  items,
  index,
  onChange,
  accessibilityLabel,
  style,
}: {
  items: ReadonlyArray<SwipeChip>;
  index: number;
  onChange: (next: number) => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const ref = useRef<ScrollView>(null);
  const offsets = useRef<number[]>([]);
  const guard = useSectionSwipeGuard();
  useEffect(() => {
    const x = offsets.current[index];
    if (typeof x === "number") ref.current?.scrollTo({ x: Math.max(0, x - spacing.xl), animated: true });
  }, [index]);
  return (
    <ScrollView
      ref={ref}
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      style={[styles.rail, style]}
      contentContainerStyle={styles.railContent}
      {...guard}
    >
      {items.map((item, i) => (
        <View key={item.key} onLayout={(event) => { offsets.current[i] = event.nativeEvent.layout.x; }}>
          <Chip label={item.label} icon={item.icon} role="tab" selected={i === index} onPress={() => onChange(i)} />
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  rail: { flexGrow: 0 },
  railContent: { gap: spacing.sm, paddingVertical: spacing.xs },
});
