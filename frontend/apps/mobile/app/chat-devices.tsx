/**
 * Me → Privacy → Chat devices. Each phone has its own encryption keys. A new
 * phone is set up by itself when you sign in (T135): your other phones and
 * your email are told, and your chat history comes along from the cloud copy.
 * A phone from an older version that is still unconfirmed can be confirmed
 * here, from another phone or with an emailed code.
 */
import { useState } from "react";
import { RefreshControl, StyleSheet, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { ScrollView } from "../src/components/ui/scroll";
import { colors, radius, spacing } from "../src/theme";
import { AppText } from "../src/components/ui/text";
import { Badge } from "../src/components/ui/badge";
import { Button } from "../src/components/ui/button";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../src/components/ui/detail-header";
import { ErrorState, SkeletonRow } from "../src/components/ui/state-views";
import { confirmDialog, showToast } from "../src/components/ui/dialog";
import { errorMessage } from "../src/lib/errors";
import { relativeTime } from "../src/lib/dates";
import { useAuth } from "../src/stores/auth";
import { decideDevice, deviceStatus, myDevices, type MyDevice } from "../src/features/chat/crypto/e2ee";
import { requestDeviceCode, verifyDeviceCode } from "../src/features/chat/device-code";
import { CodeInput } from "../src/components/auth/code-input";
import { haptic } from "../src/lib/haptics";

export default function ChatDevicesScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const userId = useAuth((s) => s.session?.user.id ?? null);
  const status = useQuery({ queryKey: ["chat", "device-status", userId], queryFn: () => deviceStatus(userId!), enabled: Boolean(userId) });
  const devices = useQuery({ queryKey: ["chat", "devices", userId], queryFn: myDevices, enabled: Boolean(userId) && status.isSuccess });
  const [busy, setBusy] = useState<number | null>(null);
  const refresh = () => { void status.refetch(); void devices.refetch(); };
  const me = status.data;
  // Approve this phone with a code emailed to the account (no other phone needed).
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [codeBusy, setCodeBusy] = useState<"send" | "verify" | null>(null);
  const [waitUntil, setWaitUntil] = useState(0);
  const sendCode = async () => {
    if (!me || codeBusy) return;
    setCodeBusy("send");
    setCodeError(null);
    const result = await requestDeviceCode(me.deviceId);
    setCodeBusy(null);
    if (!result.ok) {
      if (result.retryAfter) setWaitUntil(Date.now() + result.retryAfter * 1000);
      setCodeError(result.message);
      return;
    }
    if (result.approved) { refresh(); return; }
    haptic.success();
    setCodeSent(true);
    setWaitUntil(Date.now() + 60_000);
    showToast(result.message, { icon: "mail-outline" });
  };
  const checkCode = async (value: string) => {
    if (!me || codeBusy || value.replace(/\D/g, "").length !== 6) return;
    setCodeBusy("verify");
    setCodeError(null);
    const result = await verifyDeviceCode(me.deviceId, value);
    setCodeBusy(null);
    if (!result.ok) {
      haptic.warning();
      setCodeError(result.message);
      setCode("");
      return;
    }
    haptic.success();
    showToast(result.message, { icon: "checkmark-circle" });
    setCodeSent(false);
    setCode("");
    refresh();
  };

  const decide = async (device: { device_id: number; name: string | null }, approve: boolean) => {
    const name = device.name ?? "New phone";
    if (!approve && !(await confirmDialog({ title: `Remove ${name}?`, message: "It stops receiving your encrypted messages. To use chats there again, it has to be approved again.", confirmLabel: "Remove", destructive: true }))) return;
    setBusy(device.device_id);
    try {
      await decideDevice(userId!, device.device_id, approve);
      showToast(approve ? `${name} approved` : `${name} removed`, { icon: "checkmark-circle" });
      refresh();
    } catch (error) { showToast(errorMessage(error), { icon: "alert-circle-outline" }); } finally { setBusy(null); }
  };

  const row = (d: MyDevice) => {
    const current = d.device_id === me?.deviceId;
    return (
      <View key={d.device_id} style={styles.row}>
        <Ionicons name="phone-portrait-outline" size={22} color={colors.royalSteel} />
        <View style={styles.flex}>
          <View style={styles.line}>
            <AppText variant="subtitle" numberOfLines={1}>{d.name ?? "Phone"}</AppText>
            {current ? <Badge label="This phone" /> : null}
          </View>
          <AppText variant="caption">{d.approved ? "Active" : "Not confirmed yet"} · {d.last_seen_at ? `active ${relativeTime(d.last_seen_at)}` : `added ${relativeTime(d.created_at)}`}</AppText>
        </View>
        {!current && me?.approved ? (
          d.approved
            ? <Button size="sm" variant="ghost" label="Remove" loading={busy === d.device_id} onPress={() => void decide(d, false)} />
            : <Button size="sm" label="Approve" loading={busy === d.device_id} onPress={() => void decide(d, true)} />
        ) : null}
      </View>
    );
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + DETAIL_BAR_HEIGHT }]}>
      <DetailHeader title="Chat devices" />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xl }]} refreshControl={<RefreshControl refreshing={status.isRefetching || devices.isRefetching} onRefresh={refresh} />}>
        {status.isError ? <ErrorState error={status.error} onRetry={refresh} /> : !me ? <SkeletonRow /> : (
          <>
            {!me.approved ? (
              <View style={styles.notice}>
                <Ionicons name="shield-checkmark-outline" size={22} color={colors.royalSteel} />
                <AppText variant="small" style={styles.flex}>One more step for this phone: confirm it with the code below, or tap Approve on another phone you use (Me → Privacy → Chat devices). It takes a moment, and your chats appear as soon as it's done.</AppText>
              </View>
            ) : null}
            {!me.approved ? (
              <View style={styles.codeCard}>
                <AppText variant="subtitle">Confirm with an email code</AppText>
                <AppText variant="small" tone="muted">
                  {codeSent ? "Enter the 6-digit code we emailed you. It works for 10 minutes and only on this phone." : "We email you a 6-digit code. No other phone is needed. Your other phones and your email are told when this phone is added."}
                </AppText>
                {codeSent ? (
                  <CodeInput value={code} onChange={(v) => { setCode(v); setCodeError(null); }} onComplete={(v) => void checkCode(v)} error={codeError} />
                ) : codeError ? (
                  <AppText variant="caption" tone="danger">{codeError}</AppText>
                ) : null}
                {codeSent ? (
                  <Button label="Approve this phone" loading={codeBusy === "verify"} disabled={code.length !== 6} onPress={() => void checkCode(code)} fullWidth />
                ) : null}
                <Button
                  label={codeSent ? "Send a new code" : "Email me a code"}
                  variant={codeSent ? "ghost" : "secondary"}
                  icon="mail-outline"
                  loading={codeBusy === "send"}
                  disabled={Date.now() < waitUntil && codeSent}
                  onPress={() => void sendCode()}
                  fullWidth
                />
              </View>
            ) : null}
            {me.approved && me.pending.length ? (
              <View style={styles.card}>
                <AppText variant="label" style={styles.subhead}>New phones to confirm</AppText>
                {me.pending.map((p) => (
                  <View key={p.device_id} style={styles.row}>
                    <Ionicons name="alert-circle-outline" size={22} color={colors.warning} />
                    <View style={styles.flex}>
                      <AppText variant="subtitle">{p.name ?? "New phone"}</AppText>
                      <AppText variant="caption">Asked {relativeTime(p.created_at)}. Only approve it if it's yours.</AppText>
                    </View>
                    <Button size="sm" variant="ghost" label="Deny" onPress={() => void decide(p, false)} />
                    <Button size="sm" label="Approve" loading={busy === p.device_id} onPress={() => void decide(p, true)} />
                  </View>
                ))}
              </View>
            ) : null}
            <View style={styles.card}>
              <AppText variant="label" style={styles.subhead}>Phones with your chat keys</AppText>
              {devices.isError ? <ErrorState error={devices.error} onRetry={refresh} /> : (devices.data ?? []).map(row)}
            </View>
            <AppText variant="caption" style={styles.note}>To sign a phone out of your account completely, use Active devices.</AppText>
            <Button label="Active devices" variant="secondary" icon="log-out-outline" onPress={() => router.push("/security/devices" as Href)} />
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  flex: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.md },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, paddingVertical: spacing.xs },
  subhead: { paddingHorizontal: spacing.md, paddingTop: spacing.sm, color: colors.inkMuted },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, minHeight: 56 },
  line: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  notice: { flexDirection: "row", gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface },
  note: { paddingHorizontal: spacing.xs },
  codeCard: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface },
});

export { RouteErrorBoundary as ErrorBoundary } from "../src/components/ui/route-error";
