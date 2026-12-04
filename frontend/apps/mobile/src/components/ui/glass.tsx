/**
 * Frosted glass for the surfaces that float over content: the radio player,
 * sheets and the tab dock.
 *
 * Fast on low-end phones by design:
 *  - iOS: the system material blur.
 *  - Android 12+ (API 31): a GPU blur of the app content (BlurTargetView in the
 *    root layout), via expo-blur's `dimezisBlurViewSdk31Plus`.
 *  - Older Android, "reduce transparency", or no blur target: no blur at all —
 *    a slightly translucent tinted surface that looks the same at a glance and
 *    costs nothing. Text always sits on a tint dark enough to stay readable.
 */
import { createContext, useContext, useEffect, useState, type ComponentRef, type RefObject } from "react";
import { AccessibilityInfo, Platform, StyleSheet, type View } from "react-native";
import { BlurView } from "expo-blur";

type Target = RefObject<ComponentRef<typeof View> | null> | null;
export const GlassTargetContext = createContext<Target>(null);

export function useReduceTransparency(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceTransparencyEnabled().then(setReduce).catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener("reduceTransparencyChanged", setReduce);
    return () => sub.remove();
  }, []);
  return reduce;
}

/** True when this phone draws a real blur (otherwise callers use their solid tint). */
export function useGlassBlur(): boolean {
  const target = useContext(GlassTargetContext);
  const reduce = useReduceTransparency();
  if (reduce) return false;
  if (Platform.OS === "ios") return true;
  return Platform.OS === "android" && Number(Platform.Version) >= 31 && Boolean(target);
}

/** Absolute-fill blur layer; render it as the first child of a rounded, overflow-hidden surface. */
export function GlassFill({ tint = "dark", intensity = 40 }: { tint?: "dark" | "light"; intensity?: number }) {
  const target = useContext(GlassTargetContext);
  const blur = useGlassBlur();
  if (!blur) return null;
  return (
    <BlurView
      pointerEvents="none"
      intensity={intensity}
      tint={tint === "dark" ? "systemChromeMaterialDark" : "systemChromeMaterialLight"}
      blurMethod="dimezisBlurViewSdk31Plus"
      blurTarget={target ?? undefined}
      style={StyleSheet.absoluteFill}
    />
  );
}
