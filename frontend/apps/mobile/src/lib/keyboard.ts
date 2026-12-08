import { useEffect, useRef, useState, type ComponentRef, type RefObject } from "react";
import { Animated, Keyboard, Platform, View, type KeyboardEvent } from "react-native";
import { ENTER_EASING, ENTER_MS, prefersReducedMotion } from "./motion";

/** True while the on-screen keyboard is up (text entry: swipes between screens are paused). */
export function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", () => setOpen(true));
    const hide = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide", () => setOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return open;
}

/**
 * How far the keyboard covers a screen, as an animated height to put under the
 * chat composer. Works whether or not Android resized the window for the
 * keyboard: it measures where the screen's bottom edge is against the top of
 * the keyboard, so the bar always ends up just above the keys — never behind
 * them, never with a gap. Moves only with the keyboard: 250 ms ease-out (iOS
 * uses the keyboard's own timing), instant under Reduce Motion.
 */
export function useKeyboardInset(root: RefObject<ComponentRef<typeof View> | null>): { inset: Animated.Value; open: boolean } {
  const inset = useRef(new Animated.Value(0)).current;
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const to = (value: number, duration?: number) => {
      Animated.timing(inset, {
        toValue: value,
        duration: prefersReducedMotion() ? 0 : Math.max(120, Math.min(duration ?? ENTER_MS, 320)),
        easing: ENTER_EASING,
        useNativeDriver: false,
      }).start();
    };
    const onShow = (event: KeyboardEvent) => {
      setOpen(true);
      const top = event.endCoordinates.screenY;
      const node = root.current;
      if (!node) { to(event.endCoordinates.height, event.duration); return; }
      node.measureInWindow((_x, y, _w, height) => {
        // measureInWindow is relative to the window; on Android the window starts at the
        // top of the screen (edge-to-edge), so the two coordinate systems line up.
        const overlap = Math.max(0, Math.round(y + height - top));
        to(Number.isFinite(overlap) ? overlap : event.endCoordinates.height, event.duration);
      });
    };
    const onHide = (event: KeyboardEvent) => {
      setOpen(false);
      to(0, event?.duration);
    };
    const show = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", onShow);
    const hide = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide", onHide);
    return () => {
      show.remove();
      hide.remove();
    };
  }, [inset, root]);
  return { inset, open };
}
