/**
 * Admin mode → Staff. The staff directory with an on/off switch per account.
 * Inviting staff and editing roles stay on the website (Roles).
 */
import { useEffect, useState } from "react";
import { View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { AppText } from "../../src/components/ui/text";
import { TextField } from "../../src/components/ui/text-field";
import { confirmDialog, showToast } from "../../src/components/ui/dialog";
import { haptic } from "../../src/lib/haptics";
import { useAuth } from "../../src/stores/auth";
import { adminErrorText, staffRpc } from "../../src/features/admin/api";
import { AdminGate, AdminScreen, Card, Empty, Failed, Loading, Meta, Pill, Section, ToggleRow, adminStyles } from "../../src/features/admin/ui";

type StaffRow = { user_id: string; email: string; email_verified: boolean; is_active: boolean; role_ids: string[] };

export default function AdminStaff() {
  return (
    <AdminGate capability="staff.manage">
      <Staff />
    </AdminGate>
  );
}

function Staff() {
  const me = useAuth((s) => s.session?.user.id ?? null);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim().slice(0, 100)), 400);
    return () => clearTimeout(timer);
  }, [query]);
  const list = useQuery({ queryKey: ["admin", "staff", search], queryFn: () => staffRpc<StaffRow[]>("staff_role_staff_directory", { p_search: search, p_limit: 50 }) });
  const rows = Array.isArray(list.data) ? list.data : [];

  async function setActive(row: StaffRow, active: boolean) {
    if (!active) {
      const ok = await confirmDialog({ title: "Turn off this staff account?", message: `${row.email} loses admin access straight away, on the website and in the app.`, confirmLabel: "Turn off", destructive: true, icon: "person-remove-outline" });
      if (!ok) return;
    }
    try {
      await staffRpc("staff_user_set_active", { p_user_id: row.user_id, p_active: active });
      haptic.success();
      showToast(active ? "Staff account turned on" : "Staff account turned off", { icon: "checkmark-circle-outline" });
      await list.refetch();
    } catch (error) {
      showToast(adminErrorText(error), { icon: "alert-circle-outline" });
    }
  }

  return (
    <AdminScreen title="Staff" subtitle="Who can use admin" onRefresh={() => list.refetch()}>
      <TextField label="Search email" value={query} onChangeText={setQuery} autoCapitalize="none" autoCorrect={false} maxLength={100} />
      {list.isLoading ? <Loading /> : list.error ? <Failed error={list.error} onRetry={() => void list.refetch()} /> : (
        <Section title="Staff accounts" note="Invite people and change roles under Roles on the website." count={rows.length}>
          {!rows.length ? <Empty icon="id-card-outline" title="No staff found" /> : null}
          {rows.map((row) => (
            <Card key={row.user_id}>
              <View style={adminStyles.wrap}>
                <Pill label={row.is_active ? "Active" : "Off"} tone={row.is_active ? "success" : "neutral"} />
                <Pill label={row.email_verified ? "Verified email" : "Unverified email"} tone={row.email_verified ? "info" : "warning"} />
                {row.user_id === me ? <Pill label="You" tone="info" /> : null}
              </View>
              <AppText variant="subtitle" numberOfLines={1}>{row.email}</AppText>
              <Meta>{row.role_ids.length ? `${row.role_ids.length} role${row.role_ids.length === 1 ? "" : "s"}` : "No roles yet"}</Meta>
              <ToggleRow label="Admin access" value={row.is_active} disabled={row.user_id === me} onChange={(on) => void setActive(row, on)} note={row.user_id === me ? "You cannot turn off your own account" : undefined} />
            </Card>
          ))}
        </Section>
      )}
    </AdminScreen>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
