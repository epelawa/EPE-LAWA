import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing } from "react-native";

/** The phone's "Reduce motion" setting: slides become fades and springs settle without bounce. */
export function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (alive) setReduce(value);
    }).catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduce);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return reduce;
}

/** Spring used by every swipe snap (section pager, sub-tabs): settles smoothly with momentum, no overshoot. */
export const SNAP_SPRING = { damping: 26, stiffness: 230, mass: 0.9, overshootClamping: true } as const;

/**
 * Popups, sheets, dialogs, toasts and loading states all move the same way:
 * a short fade with a slight slide, easing out, never a bounce or overshoot.
 * With "Reduce motion" on they only fade, and faster.
 */
export const ENTER_MS = 260;
export const EXIT_MS = 200;
export const ENTER_EASING = Easing.out(Easing.cubic);
export const EXIT_EASING = Easing.in(Easing.cubic);
/** How far a popup slides while it fades in (dp). */
export const ENTER_SLIDE = 12;

let reduceNow = false;
void AccessibilityInfo.isReduceMotionEnabled().then((value) => { reduceNow = value; }).catch(() => undefined);
AccessibilityInfo.addEventListener("reduceMotionChanged", (value) => { reduceNow = value; });

/** The current "Reduce motion" setting, for code outside React components. */
export function prefersReducedMotion(): boolean {
  return reduceNow;
}

/** Animate a 0→1 value in (fade + slide is up to the caller's interpolation). */
export function animateIn(value: Animated.Value, options: { nativeDriver?: boolean } = {}): Animated.CompositeAnimation {
  return Animated.timing(value, { toValue: 1, duration: reduceNow ? 140 : ENTER_MS, easing: ENTER_EASING, useNativeDriver: options.nativeDriver ?? true });
}

/** Animate a 1→0 value out. */
export function animateOut(value: Animated.Value, options: { nativeDriver?: boolean } = {}): Animated.CompositeAnimation {
  return Animated.timing(value, { toValue: 0, duration: reduceNow ? 120 : EXIT_MS, easing: EXIT_EASING, useNativeDriver: options.nativeDriver ?? true });
}

/** The slight slide that goes with a fade (none with Reduce motion). */
export function slideFrom(value: Animated.Value, distance = ENTER_SLIDE): Animated.AnimatedInterpolation<number> {
  return value.interpolate({ inputRange: [0, 1], outputRange: [reduceNow ? 0 : distance, 0] });
}
