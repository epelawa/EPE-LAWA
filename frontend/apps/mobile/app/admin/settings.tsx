/**
 * Admin mode → Maintenance. Puts the website and the app behind the "We'll be
 * right back" screen while something is being fixed, and takes it off again.
 */
import { View } from "react-native";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { confirmDialog, showToast } from "../../src/components/ui/dialog";
import { haptic } from "../../src/lib/haptics";
import { adminErrorText, staffRpc } from "../../src/features/admin/api";
import { AdminGate, AdminScreen, Card, Failed, Loading, Meta, Pill, Section, adminStyles } from "../../src/features/admin/ui";

type Status = { enabled: boolean; revision: number };

export default function AdminSettings() {
  return (
    <AdminGate capability="staff.manage">
      <Maintenance />
    </AdminGate>
  );
}

function Maintenance() {
  const status = useQuery({
    queryKey: ["admin", "maintenance"],
    queryFn: async () => {
      const rows = await staffRpc<Status[]>("maintenance_admin_status");
      const first = Array.isArray(rows) ? rows[0] : null;
      if (!first || typeof first.enabled !== "boolean" || !Number.isSafeInteger(first.revision)) throw new Error("Maintenance status is unavailable.");
      return first;
    },
  });
  const change = useMutation({
    mutationFn: (enabled: boolean) => staffRpc("maintenance_set", { p_enabled: enabled, p_revision: status.data?.revision ?? 0 }),
    onSuccess: (_data, enabled) => {
      haptic.success();
      showToast(enabled ? "Maintenance mode is on" : "The site is back online", { icon: "checkmark-circle-outline" });
      void status.refetch();
    },
    onError: (error) => {
      showToast(adminErrorText(error), { icon: "alert-circle-outline" });
      void status.refetch();
    },
  });
  const on = status.data?.enabled === true;

  async function toggle() {
    const ok = await confirmDialog(on
      ? { title: "Bring the site back?", message: "Everyone can use the website and the app again.", confirmLabel: "Bring back online", icon: "checkmark-circle-outline" }
      : { title: "Turn on maintenance mode?", message: "Readers see “We'll be right back” on the website and in the app until you turn it off. Staff can still sign in to admin.", confirmLabel: "Turn on", destructive: true, icon: "construct-outline" });
    if (ok) change.mutate(!on);
  }

  return (
    <AdminScreen title="Maintenance" subtitle="Take the site offline for a moment" onRefresh={() => status.refetch()}>
      {status.isLoading ? <Loading /> : status.error ? <Failed error={status.error} onRetry={() => void status.refetch()} /> : (
        <Section title="Status">
          <Card tone={on ? "warning" : "success"}>
            <View style={adminStyles.row}>
              <Pill label={on ? "Maintenance on" : "Online"} tone={on ? "warning" : "success"} icon={on ? "construct-outline" : "checkmark-circle-outline"} />
            </View>
            <AppText variant="subtitle">{on ? "Readers see “We'll be right back”." : "The website and the app are open to everyone."}</AppText>
            <Button label={on ? "Bring the site back online" : "Turn on maintenance mode"} variant={on ? "primary" : "danger"} icon={on ? "play-circle-outline" : "construct-outline"} loading={change.isPending} onPress={() => void toggle()} fullWidth />
            <Meta>If someone else changed this meanwhile, your change is refused and the status refreshes.</Meta>
          </Card>
        </Section>
      )}
    </AdminScreen>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
