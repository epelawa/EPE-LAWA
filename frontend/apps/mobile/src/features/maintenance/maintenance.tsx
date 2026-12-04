/**
 * App maintenance mode follows the website: the same switch (Admin →
 * Maintenance) drives `public.maintenance_status()`, the RPC the website's
 * proxy reads, so the site and the app pause and reopen together.
 *
 * Light on the server: one tiny RPC every 5 minutes while the app is open
 * (paused in the background), every minute only while the maintenance screen
 * is showing so the app reopens soon after maintenance ends. Offline or a
 * failed check never locks readers out.
 */
import { Image, StyleSheet, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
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

export function useMaintenance() {
  return useQuery({
    queryKey: MAINTENANCE_QUERY_KEY,
    queryFn: fetchMaintenanceStatus,
    staleTime: 60 * 1000,
    refetchInterval: (query) => (query.state.data ? 60 * 1000 : 5 * 60 * 1000),
    refetchOnWindowFocus: true,
    retry: 1,
  });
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
