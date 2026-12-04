/**
 * The one Live video player (Home card and the Live screen).
 *
 * - Data Saver on → plays a trimmed playlist with only the broadcast's lowest
 *   rendition (quality.ts), so it never climbs to HD.
 * - Tells the data meter when video is running, so Live video gets its own line
 *   in Data usage.
 * - The parent decides when it is mounted (focus, foreground, live state):
 *   unmounting releases the stream at once — no background data, no Stream minutes.
 */
import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { useEvent } from "expo";
import { useVideoPlayer, VideoView } from "expo-video";
import { colors } from "../../theme";
import { setLiveActive } from "../data/meter";
import { useDataSaverEnabled } from "../data/saver";
import { liveSource, type LiveSource } from "./quality";

function Video({ source, muted, paused, nativeControls, style }: { source: LiveSource; muted: boolean; paused: boolean; nativeControls: boolean; style?: StyleProp<ViewStyle> }) {
  const player = useVideoPlayer({ uri: source.uri, contentType: "hls" }, (p) => {
    p.staysActiveInBackground = false;
    p.muted = muted;
    p.audioMixingMode = muted ? "mixWithOthers" : "auto";
    if (!paused) p.play();
  });
  const { isPlaying } = useEvent(player, "playingChange", { isPlaying: player.playing });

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
  useEffect(() => () => setLiveActive(false), []);

  return <VideoView player={player} style={style} nativeControls={nativeControls} contentFit="contain" fullscreenOptions={{ enable: nativeControls }} allowsPictureInPicture={false} />;
}

export function LivePlayer({
  hls,
  muted = false,
  paused = false,
  nativeControls = true,
  style,
  onQuality,
}: {
  hls: string;
  muted?: boolean;
  paused?: boolean;
  nativeControls?: boolean;
  style?: StyleProp<ViewStyle>;
  /** Reports whether the lowest-quality stream is in use. */
  onQuality?: (lowest: boolean) => void;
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
  return <Video key={source.uri} source={source} muted={muted} paused={paused} nativeControls={nativeControls} style={style} />;
}

const styles = StyleSheet.create({
  wait: { alignItems: "center", justifyContent: "center", backgroundColor: colors.midnight },
});
