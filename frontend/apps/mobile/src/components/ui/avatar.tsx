import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { colors } from "../../theme";
import { AppText } from "./text";
import { smallImageUrl } from "../../features/data/images";
import { useDataSaverEnabled } from "../../features/data/saver";

const BACKGROUNDS = [colors.navy, colors.royalSteel, "#258052", "#7956AD", "#167C93", "#B9582B"];

export function initials(name: string | null | undefined): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? `${parts[0][0]}${parts[parts.length - 1][0]}` : (parts[0] ?? "").slice(0, 2);
  return letters.toLocaleUpperCase("en-NG") || "•";
}

/** Round portrait/logo with a deterministic initials fallback (never a broken image). */
export function Avatar({ name, uri, size = 40, square = false }: { name: string | null | undefined; uri?: string | null; size?: number; square?: boolean }) {
  const [failed, setFailed] = useState(false);
  const saver = useDataSaverEnabled();
  // Recycled list rows get a new uri: give the new image its own chance to load.
  useEffect(() => setFailed(false), [uri]);
  const seed = (name ?? "").split("").reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const shape = { width: size, height: size, borderRadius: square ? size * 0.24 : size / 2 };
  if (uri && !failed) {
    return (
      <Image
        source={{ uri: smallImageUrl(uri, 320, saver) ?? uri }}
        style={[shape, styles.image, square && styles.logo]}
        // Business logos are shown whole on white (never cropped); portraits fill the circle.
        contentFit={square ? "contain" : "cover"}
        cachePolicy="memory-disk"
        transition={150}
        onError={() => setFailed(true)}
        accessibilityIgnoresInvertColors
      />
    );
  }
  return (
    <View style={[shape, styles.fallback, { backgroundColor: BACKGROUNDS[seed % BACKGROUNDS.length] }]} accessible={false}>
      <AppText style={[styles.letters, { fontSize: Math.max(11, size * 0.36) }]} tone="inverse">
        {initials(name)}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  image: { backgroundColor: colors.mist },
  logo: { backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  fallback: { alignItems: "center", justifyContent: "center" },
  letters: { fontWeight: "800", lineHeight: undefined },
});
