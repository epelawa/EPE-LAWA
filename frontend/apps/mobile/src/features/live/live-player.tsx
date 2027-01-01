/**
 * The Live screen video player (Home never mounts a player).
 *
 * - Data Saver on → plays a trimmed playlist with only the broadcast's lowest
 *   rendition (quality.ts), so it never climbs to HD.
 * - Tells the data meter when video is running, so Live video gets its own line
 *   in Data usage.
 * - The parent decides when it is mounted (focus, foreground, live state):
 *   unmounting releases the stream at once — no background data, no Stream minutes.
 * - Camera broadcasts (sent from the admin studio over WebRTC) have no HLS at
 *   Cloudflare — its Stream Player would only say "Stream has not started yet" —
 *   so CameraPlayer plays them over WHEP in a tiny locked-down WebView page
 *   (whep-page.ts), under a second behind the studio.
 * - ReplayPlayer shows recorded replays (which do have HLS) in Cloudflare's
 *   Stream Player page.
 */
import { useGestures } from "../gestures/store";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { useEvent } from "expo";
import { useVideoPlayer, VideoView } from "expo-video";
import { WebView, type WebViewNavigation } from "react-native-webview";
import { colors } from "../../theme";
import { setLiveActive } from "../data/meter";
import { useDataSaverEnabled } from "../data/saver";
import { liveSource, type LiveSource } from "./quality";
import { playerUrl } from "./core";
import { WHEP_BASE_URL, parseWhepEvent, whepHtml, whepUrlFromIframe, type WhepEvent } from "./whep-page";

function Video({ source, muted, paused, nativeControls, style, onStopped }: { source: LiveSource; muted: boolean; paused: boolean; nativeControls: boolean; style?: StyleProp<ViewStyle>; onStopped?: () => void }) {
  const player = useVideoPlayer({ uri: source.uri, contentType: "hls" }, (p) => {
    p.staysActiveInBackground = false;
    p.muted = muted;
    p.audioMixingMode = muted ? "mixWithOthers" : "auto";
    if (!paused) p.play();
  });
  const { isPlaying } = useEvent(player, "playingChange", { isPlaying: player.playing });
  const wasPlaying = useRef(false);
  useEffect(() => {
    // A native-controls pause must release the player, not leave HLS buffering.
    if (isPlaying) wasPlaying.current = true;
    else if (wasPlaying.current) { wasPlaying.current = false; onStopped?.(); }
  }, [isPlaying, onStopped]);


  useEffect(() => {
    try {
      player.muted = muted;
      player.audioMixingMode = muted ? "mixWithOthers" : "auto";
    } catch {
      // released
    }
  }, [player, muted]);

  useEffect(() => {
    try {
      if (paused) player.pause();
      else player.play();
    } catch {
      // released
    }
  }, [player, paused]);

  useEffect(() => {
    setLiveActive(isPlaying, source.kbps || 800);
  }, [isPlaying, source.kbps]);
  useEffect(() => () => {
    setLiveActive(false);
    if (useGestures.getState().locks.video) useGestures.getState().unlock("video");
  }, []);

  // Full-screen video owns every gesture: no section swipe until it closes.
  return <VideoView player={player} style={style} nativeControls={nativeControls} contentFit="contain" fullscreenOptions={{ enable: nativeControls }} allowsPictureInPicture={false} onFullscreenEnter={() => useGestures.getState().lock("video")} onFullscreenExit={() => useGestures.getState().unlock("video")} />;
}

export function LivePlayer({
  hls,
  muted = false,
  paused = false,
  nativeControls = true,
  style,
  onQuality,
  onStopped,
}: {
  hls: string;
  muted?: boolean;
  paused?: boolean;
  nativeControls?: boolean;
  style?: StyleProp<ViewStyle>;
  /** Reports whether the lowest-quality stream is in use. */
  onQuality?: (lowest: boolean) => void;
  onStopped?: () => void;
}) {
  const saver = useDataSaverEnabled();
  const [source, setSource] = useState<LiveSource | null>(saver ? null : { uri: hls, lowest: false, kbps: 0 });

  useEffect(() => {
    let alive = true;
    if (!saver) setSource({ uri: hls, lowest: false, kbps: 0 });
    else {
      setSource(null);
      void liveSource(hls, true).then((next) => {
        if (alive) setSource(next);
      });
    }
    return () => {
      alive = false;
    };
  }, [hls, saver]);

  useEffect(() => {
    if (source) onQuality?.(source.lowest);
  }, [source, onQuality]);

  if (!source) {
    return (
      <View style={[styles.wait, style]}>
        <ActivityIndicator color={colors.white} />
      </View>
    );
  }
  return <Video key={source.uri} source={source} muted={muted} paused={paused} nativeControls={nativeControls} style={style} onStopped={onStopped} />;
}

const PLAYER_ORIGIN = /^https:\/\/[a-z0-9.-]+\.cloudflarestream\.com\//;
/** Rough rate for the data meter (WebRTC sends whatever the studio sends; the studio defaults to ~1.2 Mbps). */
const CAMERA_KBPS = 1200;

/**
 * Plays a live camera (WebRTC) broadcast over WHEP. Paused = unmounted, so nothing
 * downloads; mute changes reload the page with the new setting. The WebView runs
 * only the inline page (no navigation, no popups, no camera or microphone).
 */
export function CameraPlayer({ iframe, muted = false, paused = false, style }: { iframe: string; muted?: boolean; paused?: boolean; style?: StyleProp<ViewStyle> }) {
  const url = useMemo(() => whepUrlFromIframe(iframe), [iframe]);
  const html = useMemo(() => (url ? whepHtml(url, muted) : null), [url, muted]);
  const [state, setState] = useState<WhepEvent["state"]>("connecting");
  const [attempt, setAttempt] = useState(0);
  const active = Boolean(html) && !paused && state === "playing";

  useEffect(() => {
    setLiveActive(active, CAMERA_KBPS);
  }, [active]);
  useEffect(() => () => setLiveActive(false), []);
  useEffect(() => setState("connecting"), [html]);

  if (!html || paused) return <View style={[styles.wait, style]} />;
  if (state === "failed") {
    return (
      <Pressable style={[styles.wait, style]} onPress={() => { setState("connecting"); setAttempt((n) => n + 1); }} accessibilityRole="button" accessibilityLabel="Live video stopped. Tap to try again">
        <Text style={styles.retry}>Live video stopped · Tap to try again</Text>
      </Pressable>
    );
  }
  return (
    <View style={[styles.web, style]}>
      <WebView
        key={`${attempt}:${muted ? 1 : 0}`}
        source={{ html, baseUrl: WHEP_BASE_URL }}
        style={styles.web}
        containerStyle={StyleSheet.absoluteFill}
        originWhitelist={["https://epelawa.com"]}
        onShouldStartLoadWithRequest={(request: WebViewNavigation) => request.url === WHEP_BASE_URL || request.url.startsWith("about:")}
        onMessage={(event) => {
          const message = parseWhepEvent(event.nativeEvent.data);
          if (message) setState(message.state);
        }}
        javaScriptEnabled
        setSupportMultipleWindows={false}
        javaScriptCanOpenWindowsAutomatically={false}
        mediaPlaybackRequiresUserAction={false}
        allowsFullscreenVideo
        allowsInlineMediaPlayback
        allowsPictureInPictureMediaPlayback={false}
        allowFileAccess={false}
        geolocationEnabled={false}
        mediaCapturePermissionGrantType="deny"
        incognito
        cacheEnabled={false}
        overScrollMode="never"
        scrollEnabled={false}
        bounces={false}
        androidLayerType="hardware"
        onRenderProcessGone={() => setState("failed")}
        onContentProcessDidTerminate={() => setState("failed")}
      />
      {state !== "playing" ? (
        <View style={[StyleSheet.absoluteFill, styles.wait]} pointerEvents="none">
          <ActivityIndicator color={colors.white} />
          <Text style={styles.waitText}>{state === "waiting" ? "Waiting for the camera…" : "Connecting…"}</Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Plays a recorded replay in Cloudflare's Stream Player. Paused = unmounted,
 * so nothing downloads; mute changes reload the player with the new setting.
 * The WebView can never leave Cloudflare's player pages (no links, no popups).
 */
export function ReplayPlayer({ iframe, muted = false, paused = false, style }: { iframe: string; muted?: boolean; paused?: boolean; style?: StyleProp<ViewStyle> }) {
  const uri = useMemo(() => playerUrl(iframe, muted), [iframe, muted]);
  const [failed, setFailed] = useState(false);
  const active = Boolean(uri) && !paused && !failed;

  useEffect(() => {
    setLiveActive(active, CAMERA_KBPS);
  }, [active]);
  useEffect(() => () => setLiveActive(false), []);
  useEffect(() => setFailed(false), [uri]);

  if (failed) {
    return (
      <Pressable style={[styles.wait, style]} onPress={() => setFailed(false)} accessibilityRole="button" accessibilityLabel="Live video stopped. Tap to try again">
        <Text style={styles.retry}>Live video stopped · Tap to try again</Text>
      </Pressable>
    );
  }
  if (!uri || paused) return <View style={[styles.wait, style]} />;
  return (
    <WebView
      key={uri}
      source={{ uri }}
      style={[styles.web, style]}
      containerStyle={style}
      originWhitelist={["https://*"]}
      onShouldStartLoadWithRequest={(request: WebViewNavigation) => PLAYER_ORIGIN.test(request.url)}
      setSupportMultipleWindows={false}
      javaScriptCanOpenWindowsAutomatically={false}
      mediaPlaybackRequiresUserAction={false}
      allowsInlineMediaPlayback
      allowsFullscreenVideo
      allowsPictureInPictureMediaPlayback={false}
      allowFileAccess={false}
      geolocationEnabled={false}
      mediaCapturePermissionGrantType="deny"
      incognito
      cacheEnabled={false}
      overScrollMode="never"
      scrollEnabled={false}
      bounces={false}
      androidLayerType="hardware"
      startInLoadingState
      renderLoading={() => (
        <View style={[StyleSheet.absoluteFill, styles.wait]}>
          <ActivityIndicator color={colors.white} />
        </View>
      )}
      onError={() => setFailed(true)}
      onHttpError={() => setFailed(true)}
      onRenderProcessGone={() => setFailed(true)}
      onContentProcessDidTerminate={() => setFailed(true)}
    />
  );
}

const styles = StyleSheet.create({
  web: { backgroundColor: colors.midnight },
  retry: { color: colors.white, fontWeight: "700", textAlign: "center", padding: 16 },
  wait: { alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: colors.midnight },
  waitText: { color: "rgba(255,255,255,0.8)", fontWeight: "600" },
});
