import { StyleSheet, View } from "react-native";
import { AppText } from "../../components/ui/text";
import { Button } from "../../components/ui/button";
import { useConnection } from "../../lib/connection";
import { formatDateTime } from "../../lib/i18n";
import { useAuth } from "../../stores/auth";
import { colors, radius, spacing } from "../../theme";
import { sendableFor, uncertainFor, useOfflineQueue } from "../admin/offline-queue";

export function ConnectionSyncPanel() {
  const status = useConnection();
  const session = useAuth((state) => state.session);
  const items = useOfflineQueue((state) => state.items);
  const loaded = useOfflineQueue((state) => state.loaded);
  const flushing = useOfflineQueue((state) => state.flushing);
  const error = useOfflineQueue((state) => state.error);
  const lastConfirmedAt = useOfflineQueue((state) => state.lastConfirmedAt);
  const userId = session?.user.id ?? null;
  const pending = sendableFor(items, userId).length;
  const review = uncertainFor(items, userId).length;
  const connectionLabel = status === "online" ? "Online" : status === "connecting" ? "Connecting…" : "Offline";
  const connectionNote = status === "online"
    ? "You can refresh reads and send only eligible offline changes."
    : status === "connecting"
      ? "Waiting for the connection to settle before retrying."
      : "Loaded content may still be available. New writes wait until you reconnect.";
  const lastConfirmed = lastConfirmedAt === null || !userId
    ? "not available yet"
    : `${formatDateTime(new Date(lastConfirmedAt).toISOString())} (this session)`;
  const retryDisabled = !loaded || !userId || pending === 0 || status !== "online" || flushing;

  return (
    <View style={styles.panel} accessibilityLabel="Connection and sync">
      <View style={styles.heading}>
        <AppText variant="subtitle">Connection & sync</AppText>
        <AppText variant="caption" tone={status === "offline" ? "danger" : status === "online" ? "success" : "accent"}>{connectionLabel}</AppText>
      </View>
      <AppText variant="small" tone="muted">{connectionNote}</AppText>
      <View style={styles.row}>
        <AppText variant="body">Waiting to send</AppText>
        <AppText variant="body">{loaded && userId ? pending : "—"}</AppText>
      </View>
      <View style={styles.row}>
        <AppText variant="body">Needs review</AppText>
        <AppText variant="body">{loaded && userId ? review : "—"}</AppText>
      </View>
      <AppText variant="caption">Last confirmed offline write: {lastConfirmed}</AppText>
      {error ? <AppText variant="small" tone="danger" accessibilityLiveRegion="polite">{error}</AppText> : null}
      <Button
        label={flushing ? "Checking pending changes…" : "Retry pending changes"}
        variant="secondary"
        fullWidth
        loading={flushing}
        disabled={retryDisabled}
        onPress={() => { void useOfflineQueue.getState().flush(); }}
      />
      <AppText variant="caption">Only changes that have never been sent are retried. Unconfirmed changes stay here for review and are never replayed automatically.</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, backgroundColor: colors.cloud },
  heading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.md },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.md, minHeight: 44 },
});
