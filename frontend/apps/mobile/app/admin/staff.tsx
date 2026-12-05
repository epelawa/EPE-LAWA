/**
 * Admin mode → Staff. Everyone with admin access: their role, an on/off switch,
 * change role, or make them a normal member again (owner only). New staff are
 * made from Members → Make staff.
 */
import { useEffect, useState } from "react";
import { View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { Button } from "../../src/components/ui/button";
import { supabase } from "../../src/lib/supabase";
import { fetchStaffRoles, roleChangeError, type StaffRole } from "../../src/features/admin/queries";
import { AppText } from "../../src/components/ui/text";
import { TextField } from "../../src/components/ui/text-field";
import { confirmDialog, showToast } from "../../src/components/ui/dialog";
import { haptic } from "../../src/lib/haptics";
import { useAuth } from "../../src/stores/auth";
import { adminErrorText, staffRpc } from "../../src/features/admin/api";
import { Actions, AdminGate, AdminScreen, Card, Empty, Failed, Loading, Meta, Pill, RolePicker, Section, ToggleRow, adminStyles } from "../../src/features/admin/ui";

type StaffRow = { user_id: string; email: string; email_verified: boolean; is_active: boolean; role_ids: string[] };

export default function AdminStaff() {
  return (
    <AdminGate capability="staff.roles.manage">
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
  const roles = useQuery({ queryKey: ["admin", "staff-roles"], queryFn: fetchStaffRoles, staleTime: 60_000 });
  const roleName = (ids: string[]) => ids.map((id) => roles.data?.find((role) => role.id === id)?.name).filter(Boolean).join(", ");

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
        <Section title="Staff accounts" note="To add someone, find them under Members and tap Make staff." count={rows.length}>
          {!rows.length ? <Empty icon="id-card-outline" title="No staff found" /> : null}
          {rows.map((row) => (
            <Card key={row.user_id}>
              <View style={adminStyles.wrap}>
                <Pill label={row.is_active ? "Active" : "Off"} tone={row.is_active ? "success" : "neutral"} />
                <Pill label={row.email_verified ? "Verified email" : "Unverified email"} tone={row.email_verified ? "info" : "warning"} />
                {row.user_id === me ? <Pill label="You" tone="info" /> : null}
              </View>
              <AppText variant="subtitle" numberOfLines={1}>{row.email}</AppText>
              <Meta>{roleName(row.role_ids) || (row.role_ids.length ? "Role loading…" : "No role yet")}</Meta>
              <ToggleRow label="Admin access" value={row.is_active} disabled={row.user_id === me} onChange={(on) => void setActive(row, on)} note={row.user_id === me ? "You cannot turn off your own account" : undefined} />
              {row.user_id !== me ? <StaffActions row={row} roles={roles.data ?? []} onChanged={() => void list.refetch()} /> : null}
            </Card>
          ))}
        </Section>
      )}
    </AdminScreen>
  );
}

function StaffActions({ row, roles, onChanged }: { row: StaffRow; roles: StaffRole[]; onChanged: () => void }) {
  const [mode, setMode] = useState<"none" | "role">("none");
  const [roleId, setRoleId] = useState<string | null>(row.role_ids[0] ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function changeRole() {
    if (!roleId) return;
    setBusy(true);
    setError(null);
    const { error: failure } = await supabase().rpc("staff_member_elevate", { p_user_id: row.user_id, p_role_id: roleId });
    setBusy(false);
    if (failure) return setError(roleChangeError(failure.message));
    haptic.success();
    showToast("Role changed", { icon: "checkmark-circle-outline" });
    setMode("none");
    onChanged();
  }

  async function demote() {
    const ok = await confirmDialog({ title: "Make a normal member again?", message: `${row.email} loses all admin access straight away. Their account, posts and comments stay.`, confirmLabel: "Remove admin access", destructive: true, icon: "person-remove-outline" });
    if (!ok) return;
    const { error: failure } = await supabase().rpc("staff_member_demote", { p_user_id: row.user_id });
    if (failure) return showToast(roleChangeError(failure.message), { icon: "alert-circle-outline" });
    haptic.success();
    showToast("Now a normal member", { icon: "checkmark-circle-outline" });
    onChanged();
  }

  if (mode === "role") {
    return (
      <View style={adminStyles.gap}>
        <RolePicker roles={roles} value={roleId} onChange={setRoleId} />
        {error ? <AppText variant="small" tone="danger">{error}</AppText> : null}
        <Actions>
          <Button label="Save role" size="sm" icon="checkmark" loading={busy} disabled={!roleId} onPress={() => void changeRole()} />
          <Button label="Cancel" size="sm" variant="ghost" onPress={() => { setMode("none"); setError(null); }} />
        </Actions>
      </View>
    );
  }
  return (
    <Actions>
      <Button label="Change role" size="sm" variant="secondary" icon="swap-horizontal-outline" onPress={() => setMode("role")} />
      <Button label="Make member again" size="sm" variant="ghost" icon="person-remove-outline" onPress={() => void demote()} />
    </Actions>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
