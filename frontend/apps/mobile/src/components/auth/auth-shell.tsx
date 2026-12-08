import { useEffect, useRef, type ReactNode } from "react";
import { AccessibilityInfo, Animated, Easing, KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from "react-native";
import { ScrollView } from "../ui/scroll";
import { LinearGradient } from "expo-linear-gradient";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, shadow, spacing } from "../../theme";
import { AppText } from "../ui/text";

const LOGO = require("../../../assets/brand-logo.png");

/** Lagoon-town motifs for the footer strip: the boats, fish, palms, radio and news of Epe. */
const MOTIFS: (keyof typeof Ionicons.glyphMap)[] = ["boat-outline", "fish-outline", "leaf-outline", "radio-outline", "newspaper-outline", "sunny-outline", "boat-outline", "fish-outline"];

function useReducedMotion() {
  const reduce = useRef(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      reduce.current = value;
    });
  }, []);
  return reduce;
}

/** Two soft glows drifting slowly behind the logo — calm, never distracting. */
function Glow({ size, color, from, to, delay }: { size: number; color: string; from: [number, number]; to: [number, number]; delay: number }) {
  const t = useRef(new Animated.Value(0)).current;
  const reduce = useReducedMotion();
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(t, { toValue: 1, duration: 5200, delay, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(t, { toValue: 0, duration: 5200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    const start = setTimeout(() => {
      if (!reduce.current) loop.start();
    }, 50);
    return () => {
      clearTimeout(start);
      loop.stop();
    };
  }, [t, delay, reduce]);
  const translateX = t.interpolate({ inputRange: [0, 1], outputRange: [from[0], to[0]] });
  const translateY = t.interpolate({ inputRange: [0, 1], outputRange: [from[1], to[1]] });
  return <Animated.View pointerEvents="none" style={[styles.glow, { width: size, height: size, borderRadius: size / 2, backgroundColor: color, transform: [{ translateX }, { translateY }] }]} />;
}

/** The motif strip gently bobs like boats on the lagoon. */
function MotifStrip() {
  const t = useRef(new Animated.Value(0)).current;
  const reduce = useReducedMotion();
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(t, { toValue: 1, duration: 2600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(t, { toValue: 0, duration: 2600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    const start = setTimeout(() => {
      if (!reduce.current) loop.start();
    }, 50);
    return () => {
      clearTimeout(start);
      loop.stop();
    };
  }, [t, reduce]);
  return (
    <View style={styles.motifs} accessible={false} importantForAccessibility="no-hide-descendants">
      {MOTIFS.map((icon, i) => {
        const translateY = t.interpolate({ inputRange: [0, 1], outputRange: i % 2 ? [-2, 2] : [2, -2] });
        return (
          <Animated.View key={`${icon}-${i}`} style={{ transform: [{ translateY }], opacity: i === 0 || i === MOTIFS.length - 1 ? 0.35 : 0.7 }}>
            <Ionicons name={icon} size={18} color={colors.royalSteel} />
          </Animated.View>
        );
      })}
    </View>
  );
}

type Props = {
  /** Big line under the logo, e.g. "Welcome back". */
  title: string;
  subtitle?: string;
  /** Optional little label above the title. */
  /** Where the person is in a short flow, e.g. "Step 1 of 2". Shown under the title. */
  step?: string;
  onClose?: () => void;
  closeIcon?: "close" | "chevron-back";
  children: ReactNode;
  /** Content under the card (guest link, legal print). */
  footer?: ReactNode;
  /** Page background behind the card (defaults to the soft cloud→mist gradient). */
  backdrop?: readonly [string, string];
};

/**
 * Shared frame for every sign-in, sign-up and reset screen: an animated navy
 * hero with the logo at the top, the form card centred on the page, and an
 * Epe lagoon motif strip at the bottom. On tall phones the card sits in the
 * middle; on short ones (or with the keyboard up) everything scrolls.
 */
export function AuthShell({ title, subtitle, step, onClose, closeIcon = "close", children, footer, backdrop = [colors.cloud, colors.mist] }: Props) {
  const insets = useSafeAreaInsets();
  return (
    <LinearGradient colors={backdrop} style={styles.screen}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <LinearGradient colors={[colors.midnight, colors.navy, colors.royalSteel]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.hero, { paddingTop: insets.top + spacing.md }]}>
            <Glow size={220} color="rgba(71,127,224,0.35)" from={[-60, -40]} to={[-20, 10]} delay={0} />
            <Glow size={160} color="rgba(167,197,245,0.22)" from={[220, 40]} to={[170, -10]} delay={900} />
            <View style={styles.heroTop}>
              {onClose ? (
                <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={closeIcon === "close" ? "Close" : "Back"} hitSlop={8} style={({ pressed }) => [styles.close, pressed && styles.pressed]}>
                  <Ionicons name={closeIcon} size={22} color={colors.white} />
                </Pressable>
              ) : (
                <View style={styles.closeSpacer} />
              )}
            </View>
            <View style={styles.logoChip}>
              <Image source={LOGO} style={styles.logo} contentFit="contain" accessibilityLabel="EPE LAWA" />
            </View>
            <AppText variant="headline" tone="inverse" style={styles.center} accessibilityRole="header">
              {title}
            </AppText>
            {subtitle ? (
              <AppText variant="small" tone="inverseMuted" style={[styles.center, styles.subtitle]}>
                {subtitle}
              </AppText>
            ) : null}
            {step ? (
              <AppText variant="small" tone="inverseMuted" style={styles.center}>
                {step}
              </AppText>
            ) : null}
          </LinearGradient>

          <View style={styles.middle}>
            <View style={styles.card}>{children}</View>
            {footer}
          </View>

          <View style={[styles.bottom, { paddingBottom: insets.bottom + spacing.lg }]}>
            <MotifStrip />
            <AppText variant="caption" style={styles.center}>
              Epe · Lagos · Nigeria — news, radio and community in one place
            </AppText>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  scroll: { flexGrow: 1 },
  pressed: { opacity: 0.8 },
  center: { textAlign: "center" },
  hero: { overflow: "hidden", paddingHorizontal: spacing.lg, paddingBottom: spacing.xxxl + spacing.lg, alignItems: "center", gap: spacing.xs, borderBottomLeftRadius: 36, borderBottomRightRadius: 36 },
  glow: { position: "absolute", top: 0, left: 0 },
  heroTop: { alignSelf: "stretch", flexDirection: "row", justifyContent: "flex-start", minHeight: 44 },
  close: { width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(255,255,255,0.14)", alignItems: "center", justifyContent: "center" },
  closeSpacer: { width: 44, height: 44 },
  logoChip: { backgroundColor: colors.surface, borderRadius: radius.lg, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, marginBottom: spacing.sm, ...shadow.card },
  logo: { width: 96, height: 52 },
  subtitle: { maxWidth: 320 },
  middle: { flexGrow: 1, justifyContent: "center", paddingHorizontal: spacing.lg, marginTop: -spacing.xxxl, gap: spacing.md },
  card: { backgroundColor: colors.surface, borderRadius: radius.xl, padding: spacing.xl, gap: spacing.md, ...shadow.raised, width: "100%", maxWidth: 480, alignSelf: "center" },
  bottom: { paddingTop: spacing.xl, paddingHorizontal: spacing.lg, gap: spacing.sm, alignItems: "center" },
  motifs: { flexDirection: "row", gap: spacing.lg, alignItems: "center" },
});
