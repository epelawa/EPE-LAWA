/**
 * The app lock screen: covers everything (above every screen, below nothing)
 * while the lock is on. Opens the fingerprint / face prompt by itself when
 * allowed; the PIN pad is always there as the fallback.
 */
import { useEffect, useRef, useState } from "react";
import { Animated, AppState, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "../../components/ui/text";
import { colors, spacing } from "../../theme";
import { haptic } from "../../lib/haptics";
import { EXIT_MS, ENTER_EASING, prefersReducedMotion } from "../../lib/motion";
import { checkPin, LOCK_AFTER_MS, PIN_MAX, PIN_MIN, unlockWithBiometric, useAppLock } from "./app-lock";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "bio", "0", "del"] as const;

export function AppLockGate() {
  const { loaded, enabled, locked, biometric, waitUntil, pinLength } = useAppLock();
  const insets = useSafeAreaInsets();
  const [pin, setPin] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [visible, setVisible] = useState(locked);
  const opacity = useRef(new Animated.Value(1)).current;
  const backgroundAt = useRef<number | null>(null);

  useEffect(() => { void useAppLock.getState().load(); }, []);

  // Locks again after 30 seconds in the background.
  useEffect(() => {
    if (!enabled) return;
    const sub = AppState.addEventListener("change", (status) => {
      if (status === "background") backgroundAt.current = Date.now();
      if (status === "active" && backgroundAt.current && Date.now() - backgroundAt.current > LOCK_AFTER_MS) useAppLock.getState().lock();
      if (status === "active") backgroundAt.current = null;
    });
    return () => sub.remove();
  }, [enabled]);

  useEffect(() => {
    if (locked) {
      opacity.setValue(1);
      setVisible(true);
      setPin("");
      setMessage(null);
      if (biometric) void unlockWithBiometric();
      return;
    }
    if (!visible) return;
    // Unlocked: fades away (no slide, nothing to slide from).
    Animated.timing(opacity, { toValue: 0, duration: prefersReducedMotion() ? 0 : EXIT_MS, easing: ENTER_EASING, useNativeDriver: true }).start(() => setVisible(false));
  }, [locked]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!loaded || !visible) return null;

  const press = async (key: (typeof KEYS)[number]) => {
    if (key === "bio") { void unlockWithBiometric(); return; }
    haptic.select();
    if (key === "del") { setPin((p) => p.slice(0, -1)); return; }
    const next = (pin + key).slice(0, PIN_MAX);
    setPin(next);
    // Only a complete PIN is checked, so half-typed digits never count as wrong tries.
    const full = pinLength ?? PIN_MAX;
    if (next.length < (pinLength ?? PIN_MIN)) return;
    const result = await checkPin(next, next.length >= full);
    if (result === "ok") { haptic.success(); return; }
    if (result === "wrong" && next.length < full) return;
    haptic.error();
    setPin("");
    setMessage(result === "wait" ? "Too many tries. Wait 30 seconds, then try again." : "Wrong PIN. Try again.");
  };

  const waiting = Date.now() < waitUntil;
  return (
    <Animated.View style={[styles.cover, { opacity, paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.lg }]} accessibilityViewIsModal>
      <View style={styles.head}>
        <Ionicons name="lock-closed" size={36} color={colors.white} />
        <AppText variant="title" tone="inverse">Epe Lawa is locked</AppText>
        <AppText variant="small" tone="inverse" style={styles.center}>{message ?? (biometric ? "Use your fingerprint or face, or enter your PIN" : "Enter your PIN")}</AppText>
        <View style={styles.dots} accessibilityLabel={`${pin.length} digits entered`}>
          {Array.from({ length: pinLength ?? Math.max(PIN_MIN, pin.length) }).map((_, i) => <View key={i} style={[styles.dot, i < pin.length && styles.dotOn]} />)}
        </View>
      </View>
      <View style={styles.pad}>
        {KEYS.map((key) => {
          if (key === "bio" && !biometric) return <View key={key} style={styles.key} />;
          const label = key === "del" ? "Delete" : key === "bio" ? "Use fingerprint or face" : key;
          return (
            <Pressable key={key} disabled={waiting && key !== "del"} onPress={() => void press(key)} style={({ pressed }) => [styles.key, pressed && styles.keyPressed]} accessibilityRole="button" accessibilityLabel={label}>
              {key === "del" ? <Ionicons name="backspace-outline" size={26} color={colors.white} />
                : key === "bio" ? <Ionicons name="finger-print" size={28} color={colors.white} />
                : <AppText variant="title" tone="inverse">{key}</AppText>}
            </Pressable>
          );
        })}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  cover: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 1000, elevation: 1000, backgroundColor: "#0B1B3A", justifyContent: "space-between", alignItems: "center" },
  head: { alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.lg },
  center: { textAlign: "center", opacity: 0.85 },
  dots: { flexDirection: "row", gap: 14, marginTop: spacing.md, minHeight: 16 },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: "rgba(255,255,255,0.7)" },
  dotOn: { backgroundColor: "#FFFFFF", borderColor: "#FFFFFF" },
  pad: { flexDirection: "row", flexWrap: "wrap", width: 288, justifyContent: "space-between", rowGap: spacing.md },
  key: { width: 80, height: 64, borderRadius: 32, alignItems: "center", justifyContent: "center" },
  keyPressed: { backgroundColor: "rgba(255,255,255,0.14)" },
});
