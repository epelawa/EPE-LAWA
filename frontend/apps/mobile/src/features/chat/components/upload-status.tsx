import { useSyncExternalStore } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { AppText } from "../../../components/ui/text";
import { colors, radius, spacing } from "../../../theme";
import { subscribeUploadProgress, uploadProgress } from "../outbox";

/** \"Uploading 45%\" with a thin bar and Cancel, on a photo, video, voice note or file that is still going up. */
export function UploadStatus({ localId, own, onCancel }: { localId: string; own: boolean; onCancel?: () => void }) {
  const fraction = useSyncExternalStore(subscribeUploadProgress, () => uploadProgress(localId));
  const percent = fraction === null ? null : Math.round(fraction * 100);
  return (
    <View style={styles.wrap} accessibilityLiveRegion="polite">
      <View style={styles.row}>
        <AppText variant="small" tone={own ? "inverseMuted" : "muted"} style={styles.flex}>
          {percent === null ? "Waiting to upload…" : `Uploading ${percent}%`}
        </AppText>
        {onCancel ? (
          <Pressable onPress={onCancel} hitSlop={12} style={styles.cancel} accessibilityRole="button" accessibilityLabel="Cancel sending">
            <AppText variant="small" tone={own ? "inverse" : "accent"} style={styles.bold}>Cancel</AppText>
          </Pressable>
        ) : null}
      </View>
      <View style={[styles.track, own && styles.trackOwn]}>
        <View style={[styles.fill, own && styles.fillOwn, { width: `${percent ?? 0}%` }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6, minWidth: 180 },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  flex: { flex: 1 },
  bold: { fontWeight: "700" },
  cancel: { minHeight: 32, justifyContent: "center" },
  track: { height: 3, borderRadius: radius.pill, backgroundColor: colors.hairline, overflow: "hidden" },
  trackOwn: { backgroundColor: "rgba(255,255,255,0.3)" },
  fill: { height: 3, backgroundColor: colors.accentFill },
  fillOwn: { backgroundColor: colors.white },
});
