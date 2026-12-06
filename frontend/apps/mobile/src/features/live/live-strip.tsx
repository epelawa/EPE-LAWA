/**
 * Home-screen Live News ticker: a TV-style breaking ticker that scrolls the staff headlines. Renders nothing
 * when there is nothing to say. Animation runs on the native driver and stops
 * when "reduce motion" is on.
 */
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../../components/ui/text";
import { haptic } from "../../lib/haptics";
import { tickerRoute, useActiveTicker, useLiveNews, type TickerLine } from "./live";

function Ticker({ lines }: { lines: TickerLine[] }) {
  const router = useRouter();
  const [width, setWidth] = useState(0);
  const [boxWidth, setBoxWidth] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(false);
  const shift = useRef(new Animated.Value(0)).current;
  const text = lines.map((line) => line.text).join("     ◆     ");
  const label = lines[0]?.tone === "update" ? "UPDATE" : lines[0]?.tone === "live" ? "LIVE" : "BREAKING";
  const target = lines.map((line) => tickerRoute(line.url)).find(Boolean) ?? null;

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (reduceMotion || !width || !boxWidth || width <= boxWidth) {
      shift.setValue(0);
      return;
    }
    shift.setValue(boxWidth);
    const loop = Animated.loop(
      Animated.timing(shift, { toValue: -width, duration: ((width + boxWidth) / 45) * 1000, easing: Easing.linear, useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [reduceMotion, width, boxWidth, shift]);

  return (
    <Pressable
      onPress={target ? () => { haptic.tap(); router.push(target as Href); } : undefined}
      accessibilityRole={target ? "link" : "text"}
      accessibilityLabel={`${label}: ${lines.map((l) => l.text).join(". ")}`}
      style={styles.ticker}
    >
      <View style={styles.tickerLabel}>
        <AppText variant="caption" style={styles.tickerLabelText}>{label}</AppText>
      </View>
      <View style={styles.tickerViewport} onLayout={(e) => setBoxWidth(e.nativeEvent.layout.width)}>
        <Animated.View style={[reduceMotion ? styles.tickerStill : styles.tickerTrack, { transform: [{ translateX: shift }] }]}>
          <AppText
            variant="small"
            numberOfLines={reduceMotion ? 2 : 1}
            style={styles.tickerText}
            onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          >
            {text}
          </AppText>
        </Animated.View>
      </View>
    </Pressable>
  );
}

/** The breaking ticker (the on-air card itself is HomeLive, at the top of Home). */
export function LiveStrip() {
  const { data } = useLiveNews();
  const ticker = useActiveTicker(data?.ticker);
  if (!ticker.length) return null;
  return (
    <View style={styles.wrap}>
      <Ticker lines={ticker} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  ticker: { flexDirection: "row", alignItems: "stretch", borderRadius: radius.md, overflow: "hidden", backgroundColor: colors.midnight, minHeight: 38 },
  tickerLabel: { justifyContent: "center", paddingHorizontal: spacing.md, backgroundColor: colors.live },
  tickerLabelText: { color: colors.white, fontWeight: "800", letterSpacing: 1 },
  tickerViewport: { flex: 1, overflow: "hidden", justifyContent: "center" },
  // Wide enough that the line never wraps; the text measures its own width.
  tickerTrack: { flexDirection: "row", position: "absolute", left: 0, width: 6000 },
  tickerStill: { paddingVertical: spacing.xs },
  tickerText: { color: colors.white, paddingHorizontal: spacing.md, fontWeight: "600" },
});
