/** Up to 5 screenshots or photos for a ticket: add, preview, remove. */
import { Pressable, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../../components/ui/text";
import { showToast } from "../../components/ui/dialog";
import { errorMessage } from "../../lib/errors";
import { pickListingPhotos, type DraftPhoto } from "../listings/api";

export const MAX_TICKET_PHOTOS = 5;

export function TicketPhotos({ photos, onChange, disabled }: { photos: DraftPhoto[]; onChange: (photos: DraftPhoto[]) => void; disabled?: boolean }) {
  const add = async () => {
    try {
      const { photos: picked, skipped } = await pickListingPhotos(MAX_TICKET_PHOTOS - photos.length);
      if (picked.length) onChange([...photos, ...picked].slice(0, MAX_TICKET_PHOTOS));
      if (skipped) showToast(skipped, { icon: "information-circle-outline" });
    } catch (error) {
      showToast(errorMessage(error), { icon: "alert-circle-outline" });
    }
  };
  return (
    <View style={styles.row}>
      {photos.map((photo) => (
        <View key={photo.key} style={styles.thumb}>
          <Image source={{ uri: photo.uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
          <Pressable onPress={() => onChange(photos.filter((p) => p.key !== photo.key))} accessibilityRole="button" accessibilityLabel="Remove photo" hitSlop={8} style={styles.remove} disabled={disabled}>
            <Ionicons name="close" size={14} color={colors.white} />
          </Pressable>
        </View>
      ))}
      {photos.length < MAX_TICKET_PHOTOS ? (
        <Pressable onPress={() => void add()} accessibilityRole="button" accessibilityLabel="Add a photo or screenshot" style={[styles.thumb, styles.add]} disabled={disabled}>
          <Ionicons name="camera-outline" size={20} color={colors.royalSteel} />
          <AppText variant="caption" tone="accent">Add</AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  thumb: { width: 64, height: 64, borderRadius: radius.md, overflow: "hidden", backgroundColor: colors.mist },
  add: { alignItems: "center", justifyContent: "center", borderWidth: 1, borderStyle: "dashed", borderColor: colors.royalSteel, gap: 2 },
  remove: { position: "absolute", top: 3, right: 3, width: 22, height: 22, borderRadius: 11, backgroundColor: "rgba(0,0,0,0.6)", alignItems: "center", justifyContent: "center" },
});
