/**
 * Admin mode → Roles (owner only). What each staff role may do: add a role,
 * rename it, switch permissions on or off, or delete it. Giving a role to a
 * person stays on the Staff screen.
 */
import { useState } from "react";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "../../src/lib/supabase";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { confirmDialog } from "../../src/components/ui/dialog";
import { staffRows } from "../../src/features/admin/api";
import { Actions, AdminGate, AdminScreen, Card, Empty, Failed, Loading, Meta, Pill, Section } from "../../src/features/admin/ui";
import { Field, useWebAction, YesNo } from "../../src/features/admin/form";

type Role = { id: string; name: string; description: string | null };
type Capability = { key: string; description: string | null };
const KEY = ["admin", "roles"] as const;

export default function AdminRoles() {
  return (
    <AdminGate capability="staff.roles.manage">
      <Roles />
    </AdminGate>
  );
}

function Roles() {
  const router = useRouter();
  const data = useQuery({
    queryKey: KEY,
    queryFn: async () => {
      const [roles, capabilities, links] = await Promise.all([
        staffRows<Role>(supabase().from("staff_roles").select("id,name,description").order("name").limit(100) as never),
        staffRows<Capability>(supabase().from("capabilities").select("key,description").order("key").limit(100) as never),
        staffRows<{ role_id: string; capability: string }>(supabase().from("staff_role_capabilities").select("role_id,capability").limit(1000) as never),
      ]);
      const byRole = new Map<string, string[]>();
      for (const link of links) byRole.set(link.role_id, [...(byRole.get(link.role_id) ?? []), link.capability]);
      return { roles, capabilities, byRole };
    },
  });
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <AdminScreen title="Roles" subtitle="What each staff role may do" onRefresh={() => data.refetch()} right={<Button label="Staff" size="sm" variant="inverse" icon="people-outline" onPress={() => router.push("/admin/staff" as never)} />}>
      {data.isLoading ? <Loading /> : data.error ? <Failed error={data.error} onRetry={() => void data.refetch()} /> : (
        <Section title="Roles" count={data.data?.roles.length ?? 0} note="To give someone a role, open Staff." action={<Button label="Add" size="sm" icon="add" onPress={() => setEditing("new")} />}>
          {editing === "new" ? <RoleForm capabilities={data.data!.capabilities} granted={[]} onClose={() => setEditing(null)} /> : null}
          {!data.data?.roles.length ? <Empty title="No roles yet" /> : null}
          {data.data?.roles.map((role) => {
            const granted = data.data!.byRole.get(role.id) ?? [];
            return editing === role.id ? <RoleForm key={role.id} role={role} capabilities={data.data!.capabilities} granted={granted} onClose={() => setEditing(null)} /> : (
              <Card key={role.id}>
                <AppText variant="subtitle">{role.name}</AppText>
                {role.description ? <AppText variant="small" tone="muted">{role.description}</AppText> : null}
                <Meta>{granted.length} permission{granted.length === 1 ? "" : "s"}{granted.includes("admin.access") ? " · Full admin" : ""}</Meta>
                <Button label="Edit" size="sm" variant="secondary" icon="create-outline" onPress={() => setEditing(role.id)} />
              </Card>
            );
          })}
        </Section>
      )}
    </AdminScreen>
  );
}

function RoleForm({ role, capabilities, granted, onClose }: { role?: Role; capabilities: Capability[]; granted: string[]; onClose: () => void }) {
  const [name, setName] = useState(role?.name ?? "");
  const [description, setDescription] = useState(role?.description ?? "");
  const [chosen, setChosen] = useState<string[]>(granted);
  const { run, busy } = useWebAction([KEY, ["admin", "staff"]]);
  return (
    <Card tone="info">
      <Field label="Role name" value={name} onChangeText={setName} maxLength={80} />
      <Field label="What this role is for" value={description} onChangeText={setDescription} multiline maxLength={500} />
      <AppText variant="subtitle">Permissions</AppText>
      {chosen.includes("admin.access") ? <Pill label="Full admin: can use every tool" tone="warning" /> : null}
      {capabilities.map((c) => (
        <YesNo key={c.key} label={c.key} note={c.description ?? undefined} value={chosen.includes(c.key)} onChange={(on) => setChosen((list) => (on ? [...list, c.key] : list.filter((k) => k !== c.key)))} />
      ))}
      <Actions>
        <Button label="Save role" size="sm" loading={busy === "save"} disabled={!name.trim() || Boolean(busy)} onPress={() => void run("roles.save", { ...(role ? { id: role.id } : {}), name: name.trim(), description: description.trim(), capability: chosen }, { tag: "save", success: "Role saved" }).then((r) => { if (r) onClose(); })} />
        <Button label="Cancel" size="sm" variant="ghost" onPress={onClose} />
        {role ? <Button label="Delete" size="sm" variant="danger" loading={busy === "delete"} disabled={Boolean(busy)} onPress={() => void confirmDialog({ title: `Delete the ${role.name} role?`, message: "People who have only this role lose their staff tools.", confirmLabel: "Delete", destructive: true }).then(async (ok) => { if (ok && await run("roles.delete", { id: role.id }, { tag: "delete", success: "Role deleted" })) onClose(); })} /> : null}
      </Actions>
    </Card>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
