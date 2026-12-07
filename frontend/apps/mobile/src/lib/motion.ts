import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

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

/** Light-bounce spring used by every swipe snap (section pager, sub-tabs). */
export const SNAP_SPRING = { damping: 22, stiffness: 240, mass: 0.9, overshootClamping: false } as const;
