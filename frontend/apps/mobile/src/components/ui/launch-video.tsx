import { useCallback, useEffect, useRef, useState } from "react";
import { Animated, Easing, Image, StyleSheet, View } from "react-native";
import { useEventListener } from "expo";
import { useVideoPlayer, VideoView } from "expo-video";
import * as SplashScreen from "expo-splash-screen";

const VIDEO = require("../../../assets/splash/splash-video.mp4");
const FINAL_FRAME = require("../../../assets/splash/splash-final-frame.png");

/** The launch colour: matches the system splash and the edges of the video. */
export const LAUNCH_FIELD = "#0A1C3D";
/** Length of the owner's launch video. */
export const LAUNCH_VIDEO_MS = 3800;
/** The first video frame must show by then; otherwise the still final frame is used. */
export const LAUNCH_START_BUDGET_MS = 1500;
/** If the video never reports its end (stalled decoder), treat it as finished. */
export const LAUNCH_STALL_BUDGET_MS = LAUNCH_VIDEO_MS + 2500;
/** The still final frame stays at least this long so the logo is seen. */
export const LAUNCH_STILL_HOLD_MS = 700;

type Mode = "video" | "still";

/**
 * Cold-launch splash. The system splash (dark blue with the logo) hands over to
 * the owner's launch video: full screen, muted, played once, no controls,
 * letterboxed on the same dark blue. The app loads underneath; Home is revealed
 * only when the video has ended AND the app is ready. If the video cannot play
 * (or the phone asks for reduced motion) the final frame is shown instead.
 */
export function LaunchVideo({ ready, reduceMotion, onFinish }: { ready: boolean; reduceMotion: boolean; onFinish: () => void }) {
  const [mode, setMode] = useState<Mode>(reduceMotion ? "still" : "video");
  const [ended, setEnded] = useState(false);
  const exit = useRef(new Animated.Value(0)).current;
  const nativeHidden = useRef(false);

  const player = useVideoPlayer(VIDEO, (p) => {
    p.muted = true;
    p.loop = false;
    p.audioMixingMode = "mixWithOthers";
    p.staysActiveInBackground = false;
    p.showNowPlayingNotification = false;
    if (!reduceMotion) p.play();
  });

  const hideNativeSplash = useCallback(() => {
    if (nativeHidden.current) return;
    nativeHidden.current = true;
    void SplashScreen.hideAsync().catch(() => undefined);
  }, []);

  const switchToStill = useCallback(() => {
    setMode("still");
    try {
      player.pause();
    } catch {
      // already released
    }
  }, [player]);

  useEventListener(player, "playToEnd", () => setEnded(true));
  useEventListener(player, "statusChange", ({ status }) => {
    if (status === "error") switchToStill();
  });

  // Reduced motion is read after the first paint: switch to the still frame then.
  useEffect(() => {
    if (reduceMotion && !ended) switchToStill();
  }, [reduceMotion, ended, switchToStill]);

  // The first frame must arrive quickly; a slow or missing decoder gets the still frame.
  useEffect(() => {
    if (mode !== "video") return;
    const start = setTimeout(() => {
      if (!nativeHidden.current) switchToStill();
    }, LAUNCH_START_BUDGET_MS);
    const stall = setTimeout(() => setEnded(true), LAUNCH_STALL_BUDGET_MS);
    return () => {
      clearTimeout(start);
      clearTimeout(stall);
    };
  }, [mode, switchToStill]);

  // The still frame counts as "ended" once the logo has been on screen briefly.
  useEffect(() => {
    if (mode !== "still") return;
    hideNativeSplash();
    const hold = setTimeout(() => setEnded(true), reduceMotion ? 0 : LAUNCH_STILL_HOLD_MS);
    return () => clearTimeout(hold);
  }, [mode, reduceMotion, hideNativeSplash]);

  // Reveal Home only when both the video has ended and the app is ready (once).
  const finish = useRef(onFinish);
  useEffect(() => {
    finish.current = onFinish;
  }, [onFinish]);
  const revealing = useRef(false);
  useEffect(() => {
    if (!ended || !ready || revealing.current) return;
    revealing.current = true;
    Animated.timing(exit, {
      toValue: 1,
      duration: reduceMotion ? 150 : 320,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start(() => finish.current());
  }, [ended, ready, exit, reduceMotion]);

  const showStill = mode === "still" || ended;

  return (
    <Animated.View
      pointerEvents={ended && ready ? "none" : "auto"}
      style={[StyleSheet.absoluteFill, styles.layer, { opacity: exit.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}
      accessible
      accessibilityLabel="EPE LAWA is starting"
    >
      {mode === "video" ? (
        <VideoView
          player={player}
          style={StyleSheet.absoluteFill}
          contentFit="contain"
          nativeControls={false}
          allowsPictureInPicture={false}
          startsPictureInPictureAutomatically={false}
          surfaceType="textureView"
          useExoShutter={false}
          onFirstFrameRender={hideNativeSplash}
        />
      ) : null}
      {showStill ? (
        <View style={StyleSheet.absoluteFill}>
          <Image source={FINAL_FRAME} resizeMode="contain" style={styles.still} onLoad={hideNativeSplash} onError={hideNativeSplash} />
        </View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  layer: { zIndex: 1000, elevation: 1000, backgroundColor: LAUNCH_FIELD },
  still: { width: "100%", height: "100%" },
});
