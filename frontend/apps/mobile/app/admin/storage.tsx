/**
 * Admin mode → Storage (owner and Super admins). Space used by the database and
 * by photos and files, the latest storage jobs, and the clean-up tools: find
 * unused files, remove them, and shrink large photos.
 */
import { useState } from "react";
import { View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { Actions, AdminGate, AdminScreen, Banner, Card, Failed, Loading, Meta, Pill, Section, adminStyles, when } from "../../src/features/admin/ui";
import { Choice, Field, useWebAction } from "../../src/features/admin/form";
import { webView } from "../../src/features/admin/web";

type Job = { id: string; kind: string; scope: string; status: string; progress: string | null; started_at: string; finished_at: string | null };
type View_ = { databaseBytes: number; tables: Array<{ name: string; bytes: number }>; jobs: Job[]; filesReady: boolean; areas: Array<{ label: string; bytes: number; count: number }> };
const KEY = ["admin", "storage"] as const;
const size = (bytes: number) => (bytes > 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : bytes > 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.round(bytes / 1e3)} KB`);

export default function AdminStorage() {
  return (
    <AdminGate capability="admin.access">
      <Storage />
    </AdminGate>
  );
}

function Storage() {
  const data = useQuery({ queryKey: KEY, queryFn: () => webView<View_>("view.storage") });
  const [scope, setScope] = useState<"both" | "public" | "private">("both");
  const [confirm, setConfirm] = useState("");
  const { run, busy } = useWebAction([KEY]);
  const d = data.data;
  const files = d?.areas.reduce((n, a) => n + a.bytes, 0) ?? 0;
  return (
    <AdminScreen title="Storage" subtitle="Database, photos and files" onRefresh={() => data.refetch()}>
      {data.isLoading ? <Loading /> : data.error ? <Failed error={data.error} onRetry={() => void data.refetch()} /> : d ? (
        <>
          <Section title="Space used">
            <Card>
              <View style={adminStyles.wrap}><Pill label={`Database ${size(d.databaseBytes)}`} tone="info" /><Pill label={`Files ${size(files)}`} tone="info" /></View>
              {d.tables.map((t) => <Meta key={t.name}>{t.name}: {size(t.bytes)}</Meta>)}
            </Card>
            {!d.filesReady ? <Banner tone="warning" text="File storage did not answer, so file sizes may be incomplete." /> : null}
            <Card>
              {d.areas.map((a) => (
                <View key={a.label} style={{ flexDirection: "row", justifyContent: "space-between" }}>
                  <AppText variant="small">{a.label}</AppText>
                  <AppText variant="small" tone="muted">{a.count} · {size(a.bytes)}</AppText>
                </View>
              ))}
            </Card>
          </Section>
          <Section title="Clean up" note="Jobs run in the background. Pull down to see progress.">
            <Card>
              <Choice label="Where" value={scope} onChange={setScope} options={[{ value: "both", label: "Everything" }, { value: "public", label: "Public photos" }, { value: "private", label: "Private files" }]} />
              <Actions>
                <Button label="Find unused files" size="sm" variant="secondary" icon="search-outline" loading={busy === "check"} disabled={Boolean(busy)} onPress={() => void run("storage.check", { scope }, { tag: "check", success: "Check started" })} />
                <Button label="Shrink photos" size="sm" variant="secondary" icon="contract-outline" loading={busy === "compress"} disabled={Boolean(busy)} onPress={() => void run("storage.compress", { scope }, { tag: "compress", success: "Shrinking started" })} />
              </Actions>
              <Field label="Type REMOVE to delete unused files" value={confirm} onChangeText={setConfirm} autoCapitalize="characters" autoCorrect={false} maxLength={6} />
              <Button label="Remove unused files" size="sm" variant="danger" icon="trash-outline" loading={busy === "remove"} disabled={confirm !== "REMOVE" || Boolean(busy)} onPress={() => void run("storage.remove", { scope, confirm }, { tag: "remove", success: "Removal started" }).then((r) => { if (r) setConfirm(""); })} />
              <Meta>Files uploaded in the last day and backups are never removed.</Meta>
            </Card>
          </Section>
          <Section title="Recent jobs" count={d.jobs.length}>
            {(d.jobs as Job[]).map((job) => (
              <Card key={job.id}>
                <View style={adminStyles.wrap}><Pill label={job.kind} /><Pill label={job.status} tone={job.status === "done" || job.status === "finished" || job.status === "completed" ? "success" : job.status === "failed" ? "danger" : "warning"} /><Pill label={job.scope} /></View>
                <Meta>Started {when(job.started_at)}{job.finished_at ? ` · finished ${when(job.finished_at)}` : ""}</Meta>
                {job.progress ? <AppText variant="small" tone="muted">{job.progress}</AppText> : null}
              </Card>
            ))}
          </Section>
        </>
      ) : null}
    </AdminScreen>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
