import { useEffect, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, View, useWindowDimensions } from "react-native";
import * as SplashScreen from "expo-splash-screen";
import { colors, spacing } from "../../theme";
import { AppText } from "./text";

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
  const { width } = useWindowDimensions();
  // Sized once: launching from a notification can resize the window mid-animation,
  // which used to make the logo jump ("twitch").
  const [logoWidth] = useState(() => Math.min(300, Math.max(160, width * 0.72)));
  const intro = useRef(new Animated.Value(0)).current;
  const tagline = useRef(new Animated.Value(0)).current;
  const halo = useRef(new Animated.Value(0)).current;
  const exit = useRef(new Animated.Value(0)).current;
  const [introDone, setIntroDone] = useState(false);

  useEffect(() => {
    // The JS layer is painted: hide the native splash underneath it.
    void SplashScreen.hideAsync().catch(() => undefined);
    if (reduceMotion) {
      intro.setValue(1);
      tagline.setValue(1);
      halo.setValue(1);
      setIntroDone(true);
      return;
    }
    Animated.timing(halo, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    Animated.sequence([
      Animated.spring(intro, { toValue: 1, damping: 16, stiffness: 120, mass: 1, useNativeDriver: true }),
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
          style={{ width: logoWidth, height: logoWidth * LOGO_RATIO, transform: [{ scale: logoScale }] }}
        />
      </View>
      <Animated.View style={[styles.footer, { opacity: tagline, transform: [{ translateY: taglineShift }] }]}>
        <View style={styles.liveDot} />
        <AppText variant="label" tone="accent">
          The voice of Epe Division
        </AppText>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  layer: { zIndex: 1000, elevation: 1000 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  halo: { position: "absolute", backgroundColor: colors.white },
  footer: { position: "absolute", bottom: spacing.xxxl + spacing.lg, alignSelf: "center", flexDirection: "row", alignItems: "center", gap: spacing.sm },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.live },
});
