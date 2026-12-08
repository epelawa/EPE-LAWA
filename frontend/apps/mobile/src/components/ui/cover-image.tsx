import { useState } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "../../theme";
import { savedImageUrl, type ThumbWidth } from "../../features/data/images";
import { useDataSaverEnabled } from "../../features/data/saver";

/** https-only remote image; anything else (or a failed load) shows a branded fallback, never a broken box. */
export function safeImageUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function CoverImage({
  uri,
  alt,
  style,
  icon = "newspaper-outline",
  thumb = 480,
  fit = "cover",
  onSize,
}: {
  uri: string | null | undefined;
  alt?: string | null;
  style?: StyleProp<ViewStyle>;
  icon?: keyof typeof Ionicons.glyphMap;
  /** Width asked from the resizer when Data Saver is on. */
  thumb?: ThumbWidth;
  /**
   * "cover" fills the box (cropping the edges); "contain" shows the whole photo, never
   * stretched, on a soft blurred copy of itself so there are no empty bars.
   */
  fit?: "cover" | "contain";
  /** The photo's real pixel size once it loads, so a screen can size its box to match. */
  onSize?: (width: number, height: number) => void;
}) {
  const [failed, setFailed] = useState(false);
  const saver = useDataSaverEnabled();
  const source = safeImageUrl(savedImageUrl(uri, thumb, saver));
  if (!source || failed) {
    return (
      <View style={[styles.fallback, style]} accessible={false}>
        <Ionicons name={icon} size={28} color={colors.iceBlue} />
      </View>
    );
  }
  const onLoad = onSize
    ? (event: { source: { width: number; height: number } }) => {
        const { width, height } = event.source;
        if (width > 0 && height > 0) onSize(width, height);
      }
    : undefined;
  const image = (
    <Image
      source={{ uri: source }}
      style={fit === "contain" ? StyleSheet.absoluteFill : [styles.image, style as never]}
      contentFit={fit}
      transition={saver ? 0 : 200}
      cachePolicy="memory-disk"
      accessibilityLabel={alt ?? undefined}
      accessible={Boolean(alt)}
      onLoad={onLoad}
      onError={() => setFailed(true)}
    />
  );
  if (fit !== "contain") return image;
  return (
    <View style={[styles.image, style, styles.clip]}>
      <Image source={{ uri: source }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={24} cachePolicy="memory-disk" accessible={false} />
      <View style={[StyleSheet.absoluteFill, styles.dim]} />
      {image}
    </View>
  );
}

const styles = StyleSheet.create({
  image: { backgroundColor: colors.mist },
  clip: { overflow: "hidden" },
  dim: { backgroundColor: "rgba(10,16,35,0.25)" },
  fallback: { backgroundColor: colors.navy, alignItems: "center", justifyContent: "center" },
});
