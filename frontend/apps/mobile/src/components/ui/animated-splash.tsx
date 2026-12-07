import { useEffect, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, View, useWindowDimensions } from "react-native";
import * as SplashScreen from "expo-splash-screen";
import { Ionicons } from "@expo/vector-icons";
import { colors, spacing } from "../../theme";
import { AppText } from "./text";

/** Bold display face bundled with the app (assets/fonts, embedded by the expo-font plugin). */
export const DISPLAY_FONT = "PlayfairDisplay_800ExtraBold";
/** The company credit shown under the logo on launch (owner brief). */
export const SPLASH_CREDIT = "Toyin Kawojue Communications";

const LOGO = require("../../../assets/brand-logo.png");
const LOGO_RATIO = 514 / 910;

/** The launch white: the same colour as the app icon, the Android icon background and the system splash. */
export const LAUNCH_WHITE = "#FAF9F5";

/**
 * Branded launch animation. The native splash (white background + logo) hands
 * over to this view on the same background with the logo at the same size, so
 * there is no flash: the logo grows out of the native icon with a gentle
 * spring while one soft halo settles behind it (no looping pulse), the tagline
 * rises in, then the layer fades and lifts away to reveal the app once `ready`.
 * Reduced-motion users get a quick fade instead.
 */
export function AnimatedSplash({ ready, reduceMotion, onFinish }: { ready: boolean; reduceMotion: boolean; onFinish: () => void }) {
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  // Sized once: launching from a notification can resize the window mid-animation,
  // which used to make the logo jump ("twitch").
  const [logoWidth] = useState(() => Math.min(300, Math.max(160, Math.min(width, height * 1.4) * 0.72)));
  const intro = useRef(new Animated.Value(0)).current;
  const tagline = useRef(new Animated.Value(0)).current;
  const credit = useRef(new Animated.Value(0)).current;
  const halo = useRef(new Animated.Value(0)).current;
  const exit = useRef(new Animated.Value(0)).current;
  const [introDone, setIntroDone] = useState(false);

  useEffect(() => {
    // The JS layer is painted: hide the native splash underneath it.
    void SplashScreen.hideAsync().catch(() => undefined);
    if (reduceMotion) {
      intro.setValue(1);
      credit.setValue(1);
      tagline.setValue(1);
      halo.setValue(1);
      setIntroDone(true);
      return;
    }
    Animated.timing(halo, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    Animated.sequence([
      Animated.spring(intro, { toValue: 1, damping: 16, stiffness: 120, mass: 1, useNativeDriver: true }),
      // The company credit slides up from below and fades in (ease-out).
      Animated.timing(credit, { toValue: 1, duration: 560, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(tagline, { toValue: 1, duration: 420, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.delay(250),
    ]).start(() => setIntroDone(true));
  }, [reduceMotion]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!ready || !introDone) return;
    Animated.timing(exit, {
      toValue: 1,
      duration: reduceMotion ? 180 : 420,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: true,
    }).start(() => onFinish());
  }, [ready, introDone]); // eslint-disable-line react-hooks/exhaustive-deps

  // Native icon: 260 dp image with the logo at 590/1024 of its width (~150 dp).
  const nativeLogo = 260 * (590 / 1024);
  const logoScale = intro.interpolate({ inputRange: [0, 1], outputRange: [nativeLogo / logoWidth, 1] });
  const layerOpacity = exit.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  // Reduced motion: a plain fade, no zoom or lift.
  const layerScale = exit.interpolate({ inputRange: [0, 1], outputRange: [1, reduceMotion ? 1 : 1.04] });
  const layerLift = exit.interpolate({ inputRange: [0, 1], outputRange: [0, reduceMotion ? 0 : -24] });
  const taglineShift = tagline.interpolate({ inputRange: [0, 1], outputRange: [14, 0] });
  const creditShift = credit.interpolate({ inputRange: [0, 1], outputRange: [36, 0] });

  return (
    <Animated.View
      pointerEvents={ready && introDone ? "none" : "auto"}
      style={[StyleSheet.absoluteFill, styles.layer, { opacity: layerOpacity, transform: [{ translateY: layerLift }, { scale: layerScale }] }]}
      accessibilityLabel="EPE LAWA is starting"
    >
      <View style={[StyleSheet.absoluteFill, { backgroundColor: LAUNCH_WHITE }]} />
      <View style={styles.center}>
        <Animated.View
          style={[
            styles.halo,
            {
              width: logoWidth * 1.25,
              height: logoWidth * 1.25,
              borderRadius: (logoWidth * 1.25) / 2,
              opacity: halo.interpolate({ inputRange: [0, 1], outputRange: [0, 0.55] }),
              transform: [{ scale: halo.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) }],
            },
          ]}
        />
        <Animated.Image
          source={LOGO}
          resizeMode="contain"
          style={{ width: logoWidth * (landscape ? 0.8 : 1), height: logoWidth * LOGO_RATIO * (landscape ? 0.8 : 1), transform: [{ scale: logoScale }] }}
        />
        <Animated.View style={{ opacity: credit, transform: [{ translateY: creditShift }], marginTop: landscape ? spacing.md : spacing.xl, paddingHorizontal: spacing.xl }}>
          <AppText
            accessibilityRole="header"
            numberOfLines={2}
            adjustsFontSizeToFit
            style={styles.credit}
          >
            {SPLASH_CREDIT}
          </AppText>
        </Animated.View>
      </View>
      <Animated.View
        style={[styles.footer, landscape && styles.footerLandscape, { opacity: tagline, transform: [{ translateY: taglineShift }] }]}
        accessible
        accessibilityLabel="The voice for Epe Division"
      >
        <View style={styles.liveDot} />
        <AppText variant="label" tone="accent">The voice</AppText>
        {/* The connecting word is a speaker: EPE LAWA is the voice that speaks for Epe Division. */}
        <View style={styles.speaker}>
          <Ionicons name="volume-high" size={13} color={colors.white} />
        </View>
        <AppText variant="label" tone="accent">Epe Division</AppText>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  layer: { zIndex: 1000, elevation: 1000 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  halo: { position: "absolute", backgroundColor: colors.white },
  footer: { position: "absolute", bottom: spacing.xxxl + spacing.lg, alignSelf: "center", flexDirection: "row", alignItems: "center", gap: spacing.sm },
  footerLandscape: { bottom: spacing.lg },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.live },
  speaker: { width: 22, height: 22, borderRadius: 11, backgroundColor: colors.royalSteel, alignItems: "center", justifyContent: "center" },
  // Slightly larger than the 12 px tagline, in the bundled display face.
  credit: { fontFamily: DISPLAY_FONT, fontSize: 17, lineHeight: 23, letterSpacing: 0.2, color: colors.navy, textAlign: "center" },
});
