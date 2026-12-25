/**
 * Admin mode → Backups. Health numbers and the weekly restore test, the
 * database backups kept in private storage, "Back up now", and restore (which
 * still waits for a reviewer to approve it on GitHub, exactly like the website).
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
import { fetchOps, valueText, type OpsLevel } from "../../src/features/admin/ops";

type Backup = { key: string; size: number; uploaded: string | null; restorable: boolean };
const KEY = ["admin", "backups"] as const;
const OPS_KEY = ["admin", "ops"] as const;
const LEVEL_TONE: Record<OpsLevel, "success" | "warning" | "danger" | "neutral"> = { ok: "success", warning: "warning", critical: "danger", unknown: "neutral" };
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
  const ops = useQuery({ queryKey: OPS_KEY, enabled: can(capabilities, "backup.read"), queryFn: fetchOps });
  const { run, busy } = useWebAction([KEY, OPS_KEY]);
  if (!allowed) return <AdminScreen title="Backups"><Empty icon="lock-closed-outline" title="Not part of your role" /></AdminScreen>;
  const labelBad = Boolean(label) && !/^[a-zA-Z0-9 _-]{0,60}$/.test(label);
  return (
    <AdminScreen title="Backups" subtitle="Weekly and on-demand database copies" onRefresh={() => Promise.all([list.refetch(), ops.refetch()])}>
      {can(capabilities, "backup.read") ? (
        <Section title="Health & restore tests" note="Checked hourly; full admins get a notification when a number crosses a level. Every Sunday the newest backup is restored into a throwaway database to prove it works.">
          {ops.isLoading ? <Loading /> : ops.error ? <Failed error={ops.error} onRetry={() => void ops.refetch()} /> : ops.data ? (
            <>
              {(() => {
                const latest = ops.data.drills[0];
                return latest
                  ? <Banner tone={latest.ok ? "success" : "danger"} text={latest.ok ? `Last restore test passed ${when(latest.created_at)}: ${latest.tables} tables, ${latest.restored_rows.toLocaleString("en-NG")} rows.` : `Last restore test failed ${when(latest.created_at)}. ${latest.detail}`} />
                  : <Banner tone="warning" text="No restore test has run yet." />;
              })()}
              {ops.data.metrics.map((metric) => (
                <Card key={metric.metric}>
                  <View style={adminStyles.wrap}>
                    <AppText variant="small" style={{ flex: 1 }}>{metric.label}</AppText>
                    <Pill label={valueText(metric)} tone={LEVEL_TONE[metric.level]} />
                  </View>
                  {metric.level === "warning" || metric.level === "critical" ? <Meta>{metric.advice}</Meta> : null}
                </Card>
              ))}
              {ops.data.alerts.slice(0, 5).map((alert) => (
                <Card key={`alert-${alert.id}`}>
                  <Pill label={alert.level === "critical" ? "Critical" : "Warning"} tone={alert.level === "critical" ? "danger" : "warning"} />
                  <AppText variant="small">{alert.message}</AppText>
                  <Meta>{when(alert.created_at)}</Meta>
                </Card>
              ))}
              <AppText variant="subtitle">Self-check</AppText>
              <Meta>Every 30 minutes the database checks the tables staff screens read, the owner accounts, stuck jobs and scheduled jobs, and fixes what it safely can.</Meta>
              {(() => {
                const heal = ops.data.selfHeal;
                if (!heal) return <Banner tone="warning" text="The self-check has not run yet." />;
                return (
                  <>
                    <Banner
                      tone={heal.problems.length ? "danger" : "success"}
                      text={heal.problems.length
                        ? `${heal.problems.length} thing(s) need a person. Last run ${when(heal.ranAt)}.`
                        : `All good. Last run ${when(heal.ranAt)}.${heal.repairsWeek ? ` ${heal.repairsWeek} fix(es) applied automatically this week.` : ""}`}
                    />
                    {heal.problems.map((line, index) => (
                      <Card key={`heal-p${index}`}><Pill label="Needs a person" tone="danger" /><AppText variant="small">{line}</AppText></Card>
                    ))}
                    {heal.repaired.map((line, index) => (
                      <Card key={`heal-r${index}`}><Pill label="Fixed" tone="success" /><AppText variant="small">{line}</AppText></Card>
                    ))}
                  </>
                );
              })()}
              {can(capabilities, "backup.create") ? (
                <Button label="Run restore test" size="sm" variant="secondary" icon="flask-outline" loading={busy === "test"} disabled={Boolean(busy)} onPress={() => void run("backups.restore_test", {}, { tag: "test" })} />
              ) : null}
            </>
          ) : null}
        </Section>
      ) : null}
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
