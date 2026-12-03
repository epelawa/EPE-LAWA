import { useEffect, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, View, useWindowDimensions } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import * as SplashScreen from "expo-splash-screen";
import { colors, spacing } from "../../theme";
import { AppText } from "./text";

const LOGO = require("../../../assets/brand-logo.png");
const LOGO_RATIO = 514 / 910;

/**
 * Branded launch animation. The native splash (cloud background + logo) hands
 * over to this view on the same background with the logo at the same size, so
 * there is no flash: the logo grows out of the native icon with a spring,
 * broadcast waves pulse out behind it, the tagline rises in, then the whole
 * layer lifts away to reveal the app once `ready`.
 * Reduced-motion users get a quick fade instead.
 */
export function AnimatedSplash({ ready, reduceMotion, onFinish }: { ready: boolean; reduceMotion: boolean; onFinish: () => void }) {
  const { width } = useWindowDimensions();
  const logoWidth = Math.min(300, width * 0.72);
  const intro = useRef(new Animated.Value(0)).current;
  const tagline = useRef(new Animated.Value(0)).current;
  const waves = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  const exit = useRef(new Animated.Value(0)).current;
  const [introDone, setIntroDone] = useState(false);

  useEffect(() => {
    // The JS layer is painted: hide the native splash underneath it.
    void SplashScreen.hideAsync().catch(() => undefined);
    if (reduceMotion) {
      intro.setValue(1);
      tagline.setValue(1);
      setIntroDone(true);
      return;
    }
    const waveLoops = waves.map((value, index) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(index * 450),
          Animated.timing(value, { toValue: 1, duration: 1500, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
          Animated.timing(value, { toValue: 0, duration: 0, useNativeDriver: true }),
        ]),
      ),
    );
    waveLoops.forEach((loop) => loop.start());
    Animated.sequence([
      Animated.spring(intro, { toValue: 1, friction: 6, tension: 50, useNativeDriver: true }),
      Animated.timing(tagline, { toValue: 1, duration: 420, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.delay(250),
    ]).start(() => setIntroDone(true));
    return () => waveLoops.forEach((loop) => loop.stop());
  }, [reduceMotion]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!ready || !introDone) return;
    Animated.timing(exit, {
      toValue: 1,
      duration: reduceMotion ? 180 : 520,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: true,
    }).start(() => onFinish());
  }, [ready, introDone]); // eslint-disable-line react-hooks/exhaustive-deps

  // Native icon: 260 dp image with the logo at 590/1024 of its width (~150 dp).
  const nativeLogo = 260 * (590 / 1024);
  const logoScale = intro.interpolate({ inputRange: [0, 1], outputRange: [nativeLogo / logoWidth, 1] });
  const layerOpacity = exit.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  const layerScale = exit.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] });
  const taglineShift = tagline.interpolate({ inputRange: [0, 1], outputRange: [14, 0] });

  return (
    <Animated.View
      pointerEvents={ready && introDone ? "none" : "auto"}
      style={[StyleSheet.absoluteFill, styles.layer, { opacity: layerOpacity, transform: [{ scale: layerScale }] }]}
      accessibilityLabel="EPE LAWA is starting"
    >
      <LinearGradient colors={[colors.cloud, colors.cloud, colors.mist]} style={StyleSheet.absoluteFill} />
      <View style={styles.center}>
        {waves.map((value, index) => (
          <Animated.View
            key={index}
            style={[
              styles.wave,
              {
                width: logoWidth,
                height: logoWidth,
                borderRadius: logoWidth / 2,
                opacity: value.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 0.28, 0] }),
                transform: [{ scale: value.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1.7] }) }],
              },
            ]}
          />
        ))}
        <Animated.Image
          source={LOGO}
          resizeMode="contain"
          style={{ width: logoWidth, height: logoWidth * LOGO_RATIO, transform: [{ scale: logoScale }] }}
        />
      </View>
      <Animated.View style={[styles.footer, { opacity: tagline, transform: [{ translateY: taglineShift }] }]}>
        <View style={styles.liveDot} />
        <AppText variant="overline" tone="accent">
          The voice of Epe Division
        </AppText>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  layer: { zIndex: 1000, elevation: 1000 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  wave: { position: "absolute", borderWidth: 2, borderColor: colors.cobalt },
  footer: { position: "absolute", bottom: spacing.xxxl + spacing.lg, alignSelf: "center", flexDirection: "row", alignItems: "center", gap: spacing.sm },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.live },
});
