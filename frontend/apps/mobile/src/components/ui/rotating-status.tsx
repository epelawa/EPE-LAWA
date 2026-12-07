import { useEffect, useRef, useState } from "react";
import { Animated, Easing, type StyleProp, type TextStyle } from "react-native";
import { AppText } from "./text";
import { useReduceMotion } from "../../lib/motion";

/** What the map assistant is doing while an answer is on its way. */
export const MAP_AI_STATUSES = [
  "Looking at the map…",
  "Checking places nearby…",
  "Reading local listings…",
  "Working out the best way there…",
  "Double-checking the details…",
  "Putting your answer together…",
] as const;

/** What the admin assistant is doing while it works on a request. */
export const ADMIN_AI_STATUSES = [
  "Reading your request…",
  "Checking the latest records…",
  "Looking at what changed…",
  "Planning the steps…",
  "Writing the reply…",
] as const;

export const ROTATE_MS = 2400;

/**
 * Status text that rotates and fades instead of a fixed "Thinking…". A real
 * step from the server (e.g. "Searching the web…") shows as soon as it
 * arrives; when nothing new comes for a while, the friendly phrases keep
 * rotating so the wait never looks stuck. Reduce motion: the text changes
 * without fading. Screen readers hear each change once (polite live region).
 */
export function RotatingStatus({ live, phrases = MAP_AI_STATUSES, style }: { live?: string | null; phrases?: readonly string[]; style?: StyleProp<TextStyle> }) {
  const reduce = useReduceMotion();
  const [index, setIndex] = useState(0);
  const [showLive, setShowLive] = useState(Boolean(live));
  const opacity = useRef(new Animated.Value(1)).current;

  // A new server step takes over the line straight away.
  useEffect(() => {
    if (live) setShowLive(true);
  }, [live]);

  useEffect(() => {
    const timer = setInterval(() => {
      const advance = () => {
        setShowLive(false);
        setIndex((value) => (value + 1) % phrases.length);
      };
      if (reduce) return advance();
      Animated.timing(opacity, { toValue: 0, duration: 220, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(() => {
        advance();
        Animated.timing(opacity, { toValue: 1, duration: 260, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
      });
    }, ROTATE_MS);
    return () => clearInterval(timer);
  }, [live, phrases, reduce, opacity]);

  const text = showLive && live ? live : phrases[index % phrases.length];
  return (
    <Animated.View style={{ opacity, flexShrink: 1 }} accessibilityLiveRegion="polite">
      <AppText variant="small" numberOfLines={2} style={style}>{text}</AppText>
    </Animated.View>
  );
}
