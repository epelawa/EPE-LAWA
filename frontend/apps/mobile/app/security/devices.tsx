/**
 * Account → Active devices. Every phone signed in to this account (with push
 * registered): name, app version, last seen. Sign one out remotely — its push
 * registration and its sign-in session both end at once. "This phone" is
 * marked; signing it out here is the same as Sign out.
 */
import { FlatList, StyleSheet, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Badge } from "../../src/components/ui/badge";
import { Button } from "../../src/components/ui/button";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../../src/components/ui/detail-header";
import { EmptyState, ErrorState, SkeletonRow } from "../../src/components/ui/state-views";
import { confirmDialog, showToast } from "../../src/components/ui/dialog";
import { errorMessage } from "../../src/lib/errors";
import { haptic } from "../../src/lib/haptics";
import { relativeTime } from "../../src/lib/dates";
import { run, supabase } from "../../src/lib/supabase";
import { useAuth } from "../../src/stores/auth";
import { useState } from "react";

type Device = { id: string; platform: string; app_version: string | null; device_name: string | null; created_at: string; last_seen_at: string | null; admin_alerts: boolean; enabled: boolean; current: boolean; token_tail: string | null };

async function fetchDevices(): Promise<Device[]> {
  const list = await run<Device[]>("member_devices", supabase().rpc("member_devices"));
  return Array.isArray(list) ? list : [];
}

export default function DevicesScreen() {
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const session = useAuth((s) => s.session);
  const signOut = useAuth((s) => s.signOut);
  const devices = useQuery({ queryKey: ["account", "devices", session?.user.id ?? null], queryFn: fetchDevices, enabled: Boolean(session) });
  const [busy, setBusy] = useState<string | null>(null);

  const remove = async (device: Device) => {
    const name = device.device_name ?? (device.platform === "ios" ? "iPhone" : "Android phone");
    const ok = await confirmDialog({
      title: device.current ? "Sign out of this phone?" : `Sign out ${name}?`,
      message: device.current ? "You will need to sign in again on this phone." : "That phone is signed out straight away and stops getting your alerts.",
      confirmLabel: "Sign out",
      destructive: true,
      icon: "log-out-outline",
    });
    if (!ok) return;
    if (device.current) return void signOut();
    setBusy(device.id);
    try {
      await run("member_device_sign_out", supabase().rpc("member_device_sign_out", { p_device_id: device.id }));
      haptic.success();
      showToast(`${name} signed out`, { icon: "checkmark-circle" });
      void client.invalidateQueries({ queryKey: ["account", "devices"] });
    } catch (error) {
      showToast(errorMessage(error), { icon: "alert-circle-outline" });
    } finally {
      setBusy(null);
    }
  };

  const top = insets.top + DETAIL_BAR_HEIGHT;
  return (
    <View style={[styles.screen, { paddingTop: top }]}>
      <DetailHeader title="Active devices" />
      {!session ? (
        <EmptyState icon="phone-portrait-outline" title="Sign in to see your devices" />
      ) : devices.isError ? (
        <ErrorState error={devices.error} onRetry={() => void devices.refetch()} />
      ) : !devices.data ? (
        <View style={styles.pad}>{[0, 1].map((i) => <SkeletonRow key={i} height={80} />)}</View>
      ) : (
        <FlatList
          data={devices.data}
          keyExtractor={(d) => d.id}
          contentContainerStyle={[styles.pad, { paddingBottom: insets.bottom + spacing.xxl }]}
          ListHeaderComponent={<AppText variant="small" tone="muted">Phones with this account signed in and alerts registered. Phones that never allowed notifications may not be listed; use Sign out everywhere to end every session.</AppText>}
          ListEmptyComponent={<EmptyState icon="phone-portrait-outline" title="No phones registered" note="Allow notifications on a phone to see it here." />}
          renderItem={({ item }) => (
            <View style={styles.row}>
              <View style={styles.icon}><Ionicons name={item.platform === "ios" ? "phone-portrait-outline" : "logo-android"} size={20} color={colors.royalSteel} /></View>
              <View style={styles.flex}>
                <View style={styles.title}>
                  <AppText variant="subtitle" numberOfLines={1} style={styles.shrink}>{item.device_name ?? (item.platform === "ios" ? "iPhone" : "Android phone")}</AppText>
                  {item.current ? <Badge label="This phone" tone="success" /> : null}
                </View>
                <AppText variant="caption" tone="muted">{[item.app_version ? `App ${item.app_version}` : null, `last active ${relativeTime(item.last_seen_at ?? item.created_at)}`, item.admin_alerts ? "admin alerts" : null, !item.enabled ? "alerts off" : null].filter(Boolean).join(" · ")}</AppText>
              </View>
              <Button label="Sign out" size="sm" variant="secondary" loading={busy === item.id} disabled={Boolean(busy)} onPress={() => void remove(item)} />
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  pad: { padding: spacing.lg, gap: spacing.md },
  flex: { flex: 1, gap: 2 },
  shrink: { flexShrink: 1 },
  title: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  icon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.mist, alignItems: "center", justifyContent: "center" },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
