import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { useVideoPlayer, VideoView } from "expo-video";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "../../../theme";
import { useReduceMotion } from "../../../lib/motion";
import type { MediaRef } from "../api";
import { signedMediaUrl } from "../media";

/**
 * A sticker: no bubble, transparent background, animated WebP / GIF play by
 * themselves and video stickers loop silently (WhatsApp / Telegram style).
 */
export function StickerView({ uri, video, size = 150, label = "Sticker" }: { uri: string; video: boolean; size?: number; label?: string }) {
  return video ? <LoopingVideo uri={uri} size={size} label={label} /> : (
    <Image source={{ uri }} style={{ width: size, height: size }} contentFit="contain" autoplay transition={120} accessibilityLabel={label} accessibilityIgnoresInvertColors />
  );
}

function LoopingVideo({ uri, size, label }: { uri: string; size: number; label: string }) {
  const reduce = useReduceMotion();
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = true;
    if (!reduce) p.play();
  });
  return (
    <View style={{ width: size, height: size }} accessible accessibilityRole="image" accessibilityLabel={label}>
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} allowsPictureInPicture={false} />
    </View>
  );
}

/** A sticker inside a message: fetched (and, in encrypted chats, decrypted) first. */
export function StickerPart({ media, video, size = 150 }: { media: MediaRef; video: boolean; size?: number }) {
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    signedMediaUrl(media).then((next) => { if (live) { setUri(next); setFailed(!next); } }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [media.key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (uri) return <StickerView uri={uri} video={video} size={size} />;
  return (
    <View style={[styles.placeholder, { width: size, height: size }]} accessibilityLabel={failed ? "Sticker not available" : "Loading sticker"}>
      {failed ? <Ionicons name="image-outline" size={28} color={colors.silver} /> : <ActivityIndicator color={colors.silver} />}
    </View>
  );
}

const styles = StyleSheet.create({
  placeholder: { alignItems: "center", justifyContent: "center", borderRadius: 18, backgroundColor: colors.mist },
});
