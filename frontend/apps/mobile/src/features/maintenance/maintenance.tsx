/**
 * App maintenance mode follows the website: the same switch (Admin →
 * Maintenance) drives `public.maintenance_status()`, the RPC the website's
 * proxy reads, so the site and the app pause and reopen together.
 *
 * Real time, no polling: the database broadcasts every change of the switch
 * on the public Realtime topic "site-status" (migration
 * 20261214100000_maintenance_realtime), and the app listens on one socket.
 * The state is read once at launch and once when the app returns to the
 * foreground or the socket reconnects (to catch a change missed while
 * offline). Offline or a failed check never locks readers out.
 */
import { useEffect } from "react";
import { AppState } from "react-native";
import { Image, StyleSheet, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, gradients, radius, spacing } from "../../theme";
import { run, supabase } from "../../lib/supabase";
import { AppText } from "../../components/ui/text";
import { Button } from "../../components/ui/button";

const LOGO = require("../../../assets/brand-logo.png");

export const MAINTENANCE_QUERY_KEY = ["maintenance", "status"] as const;

export async function fetchMaintenanceStatus(): Promise<boolean> {
  const value = await run<boolean>("maintenance_status", supabase().rpc("maintenance_status") as unknown as PromiseLike<{ data: boolean | null; error: { code?: string; message?: string } | null }>);
  return value === true;
}

export const MAINTENANCE_TOPIC = "site-status";

export function useMaintenance() {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: MAINTENANCE_QUERY_KEY,
    queryFn: fetchMaintenanceStatus,
    staleTime: Infinity, // Realtime keeps it current; no timer-based refetch.
    refetchInterval: false,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  useEffect(() => {
    let channel: ReturnType<ReturnType<typeof supabase>["channel"]> | null = null;
    let connectedOnce = false;
    try {
      channel = supabase()
        .channel(MAINTENANCE_TOPIC)
        .on("broadcast", { event: "maintenance" }, (message) => {
          const enabled = (message.payload as { enabled?: unknown } | undefined)?.enabled;
          if (typeof enabled === "boolean") client.setQueryData(MAINTENANCE_QUERY_KEY, enabled);
        })
        .subscribe((status) => {
          // A reconnect may have missed a change while the phone was offline: read the state once.
          if (status === "SUBSCRIBED") {
            if (connectedOnce) void client.invalidateQueries({ queryKey: MAINTENANCE_QUERY_KEY });
            connectedOnce = true;
          }
        });
    } catch {
      channel = null; // Missing config: the app simply never shows the gate.
    }
    const appState = AppState.addEventListener("change", (status) => {
      if (status === "active") void client.invalidateQueries({ queryKey: MAINTENANCE_QUERY_KEY });
    });
    return () => {
      appState.remove();
      if (channel) void supabase().removeChannel(channel);
    };
  }, [client]);

  return query;
}

/** Full-screen notice while maintenance is on; renders nothing otherwise. */
export function MaintenanceGate() {
  const insets = useSafeAreaInsets();
  const status = useMaintenance();
  if (status.data !== true) return null;
  return (
    <View style={styles.overlay} accessibilityViewIsModal accessibilityLiveRegion="polite">
      <LinearGradient colors={gradients.hero} style={StyleSheet.absoluteFill} />
      <View style={[styles.content, { paddingTop: insets.top + spacing.xxl, paddingBottom: insets.bottom + spacing.xxl }]}>
        <View style={styles.card}>
          <Image source={LOGO} style={styles.logo} resizeMode="contain" accessibilityLabel="EPE LAWA" />
          <View style={styles.iconWrap}>
            <Ionicons name="construct-outline" size={28} color={colors.royalSteel} />
          </View>
          <AppText variant="headline" style={styles.center}>
            We’re making EPE LAWA better
          </AppText>
          <AppText variant="body" tone="soft" style={styles.center}>
            The app and website are briefly paused for maintenance. Everything you saved stays on this phone. We’ll be back shortly.
          </AppText>
          <Button label="Check again" icon="refresh" onPress={() => void status.refetch()} loading={status.isFetching} fullWidth />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 200, elevation: 200 },
  content: { flex: 1, justifyContent: "center", paddingHorizontal: spacing.xl },
  card: { alignItems: "center", gap: spacing.md, backgroundColor: "rgba(255,255,255,0.97)", borderRadius: radius.sheet, padding: spacing.xl },
  logo: { width: 180, height: 48 },
  iconWrap: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center", backgroundColor: colors.mist },
  center: { textAlign: "center" },
});
