/**
 * Admin mode → Backups. The database backups kept in private storage, "Back up
 * now", and restore (which still waits for a reviewer to approve it on GitHub,
 * exactly like the website).
 */
import { useState } from "react";
import { View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { can, useAdminMode } from "../../src/features/admin/mode";
import { Actions, AdminGate, AdminScreen, Banner, Card, Empty, Failed, Loading, Meta, Pill, Section, adminStyles, when } from "../../src/features/admin/ui";
import { Field, useWebAction } from "../../src/features/admin/form";
import { webView } from "../../src/features/admin/web";

type Backup = { key: string; size: number; uploaded: string | null; restorable: boolean };
const KEY = ["admin", "backups"] as const;
const size = (bytes: number) => (bytes > 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : bytes > 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.round(bytes / 1e3)} KB`);

export default function AdminBackups() {
  return (
    <AdminGate>
      <Backups />
    </AdminGate>
  );
}

function Backups() {
  const capabilities = useAdminMode((s) => s.capabilities);
  const allowed = can(capabilities, "backup.read") || can(capabilities, "backup.create") || can(capabilities, "backup.restore");
  const list = useQuery({ queryKey: KEY, enabled: allowed, queryFn: () => webView<{ configured: boolean; backups: Backup[] }>("view.backups") });
  const [label, setLabel] = useState("");
  const [restoring, setRestoring] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const { run, busy } = useWebAction([KEY]);
  if (!allowed) return <AdminScreen title="Backups"><Empty icon="lock-closed-outline" title="Not part of your role" /></AdminScreen>;
  const labelBad = Boolean(label) && !/^[a-zA-Z0-9 _-]{0,60}$/.test(label);
  return (
    <AdminScreen title="Backups" subtitle="Copies of the database" onRefresh={() => list.refetch()}>
      {can(capabilities, "backup.create") ? (
        <Section title="Back up now" note="Takes a few minutes. Pull down later to see it in the list.">
          <Card>
            <Field label="Label (optional)" value={label} onChangeText={setLabel} maxLength={60} placeholder="before-election-coverage" error={labelBad ? "Letters, numbers, spaces, dash and underscore only." : null} />
            <Button label="Start backup" size="sm" icon="cloud-upload-outline" loading={busy === "backup"} disabled={labelBad || Boolean(busy)} onPress={() => void run("backups.request", { label: label.trim() }, { tag: "backup" }).then((r) => { if (r) setLabel(""); })} />
          </Card>
        </Section>
      ) : null}
      {list.isLoading ? <Loading /> : list.error ? <Failed error={list.error} onRetry={() => void list.refetch()} /> : !list.data?.configured ? (
        <Banner tone="warning" text="Backup storage is not connected on the website yet." />
      ) : (
        <Section title="Backups" count={list.data.backups.length}>
          {!list.data.backups.length ? <Empty title="No backups yet" /> : null}
          {list.data.backups.map((b) => (
            <Card key={b.key}>
              <AppText variant="small" selectable>{b.key}</AppText>
              <View style={adminStyles.wrap}><Pill label={size(b.size)} />{b.restorable ? <Pill label="Can restore" tone="success" /> : <Pill label="Old format" />}</View>
              {b.uploaded ? <Meta>Made {when(b.uploaded)}</Meta> : null}
              {can(capabilities, "backup.restore") && b.restorable ? (
                restoring === b.key ? (
                  <>
                    <Banner tone="danger" text="Restoring replaces today's data with this copy. A reviewer must still approve it on GitHub before anything changes." />
                    <Field label="Type the backup name exactly to confirm" value={confirmation} onChangeText={setConfirmation} autoCapitalize="none" autoCorrect={false} />
                    <Actions>
                      <Button label="Ask to restore" size="sm" variant="danger" loading={busy === "restore"} disabled={confirmation !== b.key || Boolean(busy)} onPress={() => void run("backups.restore", { key: b.key, confirmation }, { tag: "restore" }).then((r) => { if (r) { setRestoring(null); setConfirmation(""); } })} />
                      <Button label="Cancel" size="sm" variant="ghost" onPress={() => { setRestoring(null); setConfirmation(""); }} />
                    </Actions>
                  </>
                ) : <Button label="Restore…" size="sm" variant="ghost" icon="refresh-outline" onPress={() => { setRestoring(b.key); setConfirmation(""); }} />
              ) : null}
            </Card>
          ))}
        </Section>
      )}
    </AdminScreen>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
