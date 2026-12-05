/**
 * Admin mode → Members. Search member accounts by email or handle, send one a
 * private message, make them staff with one of the preset roles, or delete the
 * account for good. Super admins find and message members; making staff and
 * deleting accounts are the owner's (typing the member's email confirms).
 */
import { useEffect, useState } from "react";
import { View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { TextField } from "../../src/components/ui/text-field";
import { showToast } from "../../src/components/ui/dialog";
import { haptic } from "../../src/lib/haptics";
import { supabase } from "../../src/lib/supabase";
import { adminErrorText, staffRpc } from "../../src/features/admin/api";
import { fetchStaffRoles, roleChangeError, type StaffRole } from "../../src/features/admin/queries";
import { Actions, AdminGate, AdminScreen, Card, Empty, Failed, Loading, Meta, RolePicker, Section, adminStyles } from "../../src/features/admin/ui";
import { can, useAdminMode } from "../../src/features/admin/mode";

type Member = { user_id: string; email: string; handle: string; display_name: string };

export default function AdminMembers() {
  return (
    <AdminGate capability="admin.access">
      <Members />
    </AdminGate>
  );
}

function Members() {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => { setSearch(query.trim().slice(0, 100)); setPage(0); }, 400);
    return () => clearTimeout(timer);
  }, [query]);
  const list = useQuery({ queryKey: ["admin", "members", search, page], queryFn: () => staffRpc<Member[]>("admin_member_list", { p_search: search, p_offset: page * 50 }) });
  const rows = Array.isArray(list.data) ? list.data : [];
  const owner = useAdminMode((s) => can(s.capabilities, "staff.roles.manage"));
  const roles = useQuery({ queryKey: ["admin", "staff-roles"], queryFn: fetchStaffRoles, staleTime: 60_000, enabled: owner });
  return (
    <AdminScreen title="Members" subtitle={owner ? "Find, message, make staff or delete" : "Find and message members"} onRefresh={() => list.refetch()}>
      <TextField label="Search email or handle" value={query} onChangeText={setQuery} autoCapitalize="none" autoCorrect={false} placeholder="name@example.com or @handle" maxLength={100} />
      {list.isLoading ? <Loading /> : list.error ? <Failed error={list.error} onRetry={() => void list.refetch()} /> : (
        <Section title={search ? `Results for “${search}”` : "Newest members"} count={rows.length}>
          {!rows.length ? <Empty icon="people-outline" title="No members found" /> : null}
          {rows.map((member) => <MemberCard key={member.user_id} member={member} owner={owner} roles={roles.data ?? []} onChanged={() => void list.refetch()} />)}
          {page > 0 || rows.length === 50 ? (
            <Actions>
              {page > 0 ? <Button label="Previous" size="sm" variant="secondary" icon="chevron-back" onPress={() => setPage(page - 1)} /> : null}
              {rows.length === 50 ? <Button label="Next" size="sm" variant="secondary" icon="chevron-forward" onPress={() => setPage(page + 1)} /> : null}
            </Actions>
          ) : null}
        </Section>
      )}
    </AdminScreen>
  );
}

function MemberCard({ member, owner, roles, onChanged }: { member: Member; owner: boolean; roles: StaffRole[]; onChanged: () => void }) {
  const [mode, setMode] = useState<"none" | "message" | "staff" | "delete">("none");
  const [roleId, setRoleId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function message() {
    setBusy(true);
    setError(null);
    try {
      await staffRpc("admin_member_message", { p_user_id: member.user_id, p_title: title.trim(), p_body: body.trim() });
      haptic.success();
      showToast("Message sent to their inbox", { icon: "checkmark-circle-outline" });
      setMode("none");
      setTitle("");
      setBody("");
    } catch (e) {
      setError(adminErrorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError(null);
    const { error: failure } = await supabase().rpc("admin_member_delete", { p_user_id: member.user_id, p_confirm_email: confirm.trim() });
    setBusy(false);
    if (failure) {
      setError(roleChangeError(failure.message));
      return;
    }
    haptic.success();
    showToast("Account deleted", { icon: "checkmark-circle-outline" });
    onChanged();
  }

  async function makeStaff() {
    if (!roleId) return;
    setBusy(true);
    setError(null);
    const { error: failure } = await supabase().rpc("staff_member_elevate", { p_user_id: member.user_id, p_role_id: roleId });
    setBusy(false);
    if (failure) {
      setError(roleChangeError(failure.message));
      return;
    }
    haptic.success();
    showToast(`${member.display_name || member.email} is now staff`, { icon: "checkmark-circle-outline" });
    setMode("none");
    onChanged();
  }

  return (
    <Card>
      <AppText variant="subtitle">{member.display_name || "Member"}</AppText>
      <Meta>@{member.handle} · {member.email}</Meta>
      {mode === "none" ? (
        <Actions>
          <Button label="Message" size="sm" variant="secondary" icon="mail-outline" onPress={() => setMode("message")} />
          {owner ? <Button label="Make staff" size="sm" variant="secondary" icon="shield-checkmark-outline" onPress={() => setMode("staff")} /> : null}
          {owner ? <Button label="Delete account" size="sm" variant="ghost" icon="trash-outline" onPress={() => setMode("delete")} /> : null}
        </Actions>
      ) : null}
      {mode === "message" ? (
        <View style={adminStyles.gap}>
          <TextField label="Title" value={title} onChangeText={setTitle} maxLength={140} />
          <TextField label="Message" value={body} onChangeText={setBody} multiline maxLength={1000} error={error} />
          <Actions>
            <Button label="Send" size="sm" icon="send" loading={busy} disabled={!title.trim() || !body.trim()} onPress={() => void message()} />
            <Button label="Cancel" size="sm" variant="ghost" onPress={() => { setMode("none"); setError(null); }} />
          </Actions>
        </View>
      ) : null}
      {mode === "staff" ? (
        <View style={adminStyles.gap}>
          <AppText variant="small" tone="muted">Choose what they can do. They see only those parts of admin, on the website and in the app. You can change or remove it any time under Staff.</AppText>
          {roles.length ? <RolePicker roles={roles} value={roleId} onChange={setRoleId} /> : <AppText variant="small" tone="muted">Loading roles…</AppText>}
          {error ? <AppText variant="small" tone="danger">{error}</AppText> : null}
          <Actions>
            <Button label="Make staff" size="sm" icon="shield-checkmark-outline" loading={busy} disabled={!roleId} onPress={() => void makeStaff()} />
            <Button label="Cancel" size="sm" variant="ghost" onPress={() => { setMode("none"); setError(null); }} />
          </Actions>
        </View>
      ) : null}
      {mode === "delete" ? (
        <View style={adminStyles.gap}>
          <AppText variant="small" tone="muted">This deletes the account for good. Their posts and comments stay without their name; stories and records they made for the site move to you. This cannot be undone.</AppText>
          <TextField label="Type the member's email to confirm" value={confirm} onChangeText={setConfirm} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" error={error} />
          <Actions>
            <Button label="Delete permanently" size="sm" variant="danger" loading={busy} disabled={confirm.trim().toLowerCase() !== member.email.toLowerCase()} onPress={() => void remove()} />
            <Button label="Cancel" size="sm" variant="ghost" onPress={() => { setMode("none"); setError(null); setConfirm(""); }} />
          </Actions>
        </View>
      ) : null}
    </Card>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
