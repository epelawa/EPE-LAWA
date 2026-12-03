import { useState } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "../../theme";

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
}: {
  uri: string | null | undefined;
  alt?: string | null;
  style?: StyleProp<ViewStyle>;
  icon?: keyof typeof Ionicons.glyphMap;
}) {
  const [failed, setFailed] = useState(false);
  const source = safeImageUrl(uri);
  if (!source || failed) {
    return (
      <View style={[styles.fallback, style]} accessible={false}>
        <Ionicons name={icon} size={28} color={colors.iceBlue} />
      </View>
    );
  }
  return (
    <Image
      source={{ uri: source }}
      style={[styles.image, style as never]}
      contentFit="cover"
      transition={200}
      cachePolicy="memory-disk"
      accessibilityLabel={alt ?? undefined}
      accessible={Boolean(alt)}
      onError={() => setFailed(true)}
    />
  );
}

const styles = StyleSheet.create({
  image: { backgroundColor: colors.mist },
  fallback: { backgroundColor: colors.navy, alignItems: "center", justifyContent: "center" },
});
