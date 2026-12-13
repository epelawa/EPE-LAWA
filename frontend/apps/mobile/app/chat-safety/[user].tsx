import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { ScrollView } from "../../src/components/ui/scroll";
import { colors, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { QrCode } from "../../src/components/ui/qr-code";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../../src/components/ui/detail-header";
import { EmptyState, ErrorState, SkeletonRow } from "../../src/components/ui/state-views";
import { showDialog } from "../../src/components/ui/dialog";
import { useAuth } from "../../src/stores/auth";
import { fetchInfo } from "../../src/features/chat/api";
import { acknowledgeSafetyChange, safetyNumber } from "../../src/features/chat/crypto/e2ee";
import { QrScanner } from "../../src/features/chat/components/qr-scanner";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Safety number: compare in person (or scan each other's QR) to confirm nobody is in the middle. */
export default function ChatSafetyScreen() {
  const params = useLocalSearchParams<{ user: string; conversation?: string }>();
  const peer = typeof params.user === "string" && UUID.test(params.user) ? params.user.toLowerCase() : "";
  const conversation = typeof params.conversation === "string" && UUID.test(params.conversation) ? params.conversation.toLowerCase() : "";
  const insets = useSafeAreaInsets();
  const userId = useAuth((s) => s.session?.user.id ?? null);
  const [scan, setScan] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const number = useQuery({ queryKey: ["chat", "safety", userId, peer], queryFn: () => safetyNumber(userId!, peer), enabled: Boolean(userId && peer) });
  const info = useQuery({ queryKey: ["chat", "info", conversation], queryFn: () => fetchInfo(conversation), enabled: Boolean(conversation && userId) });
  const name = info.data?.peer?.display_name ?? "your contact";
  const data = number.data;
  const groups = data ? data.digits.match(/.{1,5}/g) ?? [] : [];

  const onCode = async (code: string) => {
    setScan(false);
    if (!data) return;
    const match = code.trim() === data.qr;
    await showDialog({
      title: match ? "Verified" : "The codes don't match",
      message: match
        ? `This matches, so you are talking to ${name}'s phone directly. Epe Lawa still holds this chat's history key, so it can access this chat's history.`
        : `This isn't ${name}'s current code for you. Ask them to reopen this screen and scan again. If it still doesn't match, be careful what you share.`,
      actions: [{ id: "ok", label: "OK" }],
    });
    if (match) { acknowledgeSafetyChange(peer); setAcknowledged(true); }
  };

  let body: React.ReactNode;
  if (!peer) body = <EmptyState icon="shield-outline" title="Not available" />;
  else if (number.isError) body = <ErrorState error={number.error} onRetry={() => void number.refetch()} />;
  else if (number.isLoading) body = <View style={styles.pad}><SkeletonRow /><SkeletonRow /></View>;
  else if (!data) body = <EmptyState icon="shield-outline" title="No security code yet" note={`${name} hasn't opened chats on a phone that supports encryption yet.`} />;
  else body = (
    <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xl }]}>
      {data.changedAt && !acknowledged ? (
        <View style={styles.notice}>
          <Ionicons name="alert-circle" size={20} color={colors.warning} />
          <AppText variant="small" style={styles.flex}>{name}'s security code changed {new Date(data.changedAt).toLocaleDateString("en-NG", { timeZone: "Africa/Lagos" })}. This usually means they reinstalled the app or added a phone.</AppText>
        </View>
      ) : null}
      <View style={styles.qr}><QrCode value={data.qr} label={`Security code QR for your chat with ${name}`} /></View>
      <View style={styles.digits} accessible accessibilityLabel={`Security code: ${groups.join(" ")}`}>
        {groups.map((g, i) => <AppText key={i} variant="title" style={styles.group}>{g}</AppText>)}
      </View>
      <AppText variant="body" tone="soft" style={styles.center}>
        To check that you are talking to {name}'s own phone, compare these numbers with the ones on their phone, or scan their code.
      </AppText>
      <Button label="Scan their code" icon="qr-code-outline" onPress={() => setScan(true)} fullWidth />
      {data.changedAt && !acknowledged ? <Button label="I've checked it" variant="ghost" onPress={() => { acknowledgeSafetyChange(peer); setAcknowledged(true); }} /> : null}
    </ScrollView>
  );

  return (
    <View style={[styles.screen, { paddingTop: insets.top + DETAIL_BAR_HEIGHT }]}>
      <DetailHeader title="Security code" />
      {body}
      <QrScanner visible={scan} onClose={() => setScan(false)} onCode={(c) => void onCode(c)} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  flex: { flex: 1 },
  pad: { padding: spacing.lg, gap: spacing.md },
  content: { padding: spacing.lg, gap: spacing.lg, alignItems: "stretch" },
  notice: { flexDirection: "row", gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface, alignItems: "flex-start" },
  qr: { alignSelf: "center", borderRadius: radius.lg, overflow: "hidden" },
  digits: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", columnGap: spacing.lg, rowGap: spacing.sm, paddingHorizontal: spacing.lg },
  group: { fontVariant: ["tabular-nums"], letterSpacing: 1, width: 72, textAlign: "center" },
  center: { textAlign: "center" },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
