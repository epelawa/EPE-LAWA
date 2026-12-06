/**
 * Admin mode → App problems. Errors people ran into in the app and on the
 * website (sent automatically, no personal details), grouped and counted.
 */
import { useState } from "react";
import { View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { confirmDialog } from "../../src/components/ui/dialog";
import { staffRpc } from "../../src/features/admin/api";
import { Actions, AdminGate, AdminScreen, Card, Empty, Failed, Loading, Meta, Pill, Section, adminStyles, when } from "../../src/features/admin/ui";
import { useWebAction } from "../../src/features/admin/form";

type Problem = { id: number; platform: string; app_version: string | null; place: string | null; message: string; stack: string | null; screen: string | null; occurrences: number; first_seen: string; last_seen: string };
const KEY = ["admin", "problems"] as const;

export default function AdminProblems() {
  return (
    <AdminGate capability="audit.read">
      <Problems />
    </AdminGate>
  );
}

function Problems() {
  const list = useQuery({ queryKey: KEY, queryFn: async () => (await staffRpc<Problem[]>("app_error_list", { p_days: 14, p_limit: 200 })) ?? [] });
  const [open, setOpen] = useState<number | null>(null);
  const { run, busy } = useWebAction([KEY]);
  return (
    <AdminScreen title="App problems" subtitle="Errors from the last 14 days" onRefresh={() => list.refetch()}>
      {list.isLoading ? <Loading /> : list.error ? <Failed error={list.error} onRetry={() => void list.refetch()} /> : (
        <Section title="Problems" count={list.data?.length ?? 0} action={list.data?.length ? <Button label="Clear all" size="sm" variant="ghost" loading={busy === "all"} onPress={() => void confirmDialog({ title: "Clear every problem?", message: "Use this after a fix is released. New errors appear again on their own.", confirmLabel: "Clear all", destructive: true }).then((ok) => { if (ok) void run("problems.clear", {}, { tag: "all", success: "All cleared" }); })} /> : undefined}>
          {!list.data?.length ? <Empty title="No problems reported" note="Nobody ran into an error in the last 14 days." /> : null}
          {list.data?.map((p) => (
            <Card key={p.id}>
              <View style={adminStyles.wrap}>
                <Pill label={p.platform} tone="info" />
                {p.app_version ? <Pill label={`v${p.app_version}`} /> : null}
                <Pill label={`${p.occurrences}×`} tone={p.occurrences > 10 ? "danger" : "warning"} />
              </View>
              <AppText variant="small" numberOfLines={open === p.id ? undefined : 3}>{p.message}</AppText>
              {p.screen || p.place ? <Meta>{[p.screen, p.place].filter(Boolean).join(" · ")}</Meta> : null}
              <Meta>Last {when(p.last_seen)} · first {when(p.first_seen)}</Meta>
              {open === p.id && p.stack ? <AppText variant="caption" selectable>{p.stack.slice(0, 3000)}</AppText> : null}
              <Actions>
                <Button label={open === p.id ? "Less" : "Details"} size="sm" variant="ghost" onPress={() => setOpen(open === p.id ? null : p.id)} />
                <Button label="Clear" size="sm" variant="secondary" loading={busy === String(p.id)} disabled={Boolean(busy)} onPress={() => void run("problems.clear", { id: String(p.id) }, { tag: String(p.id), success: "Cleared" })} />
              </Actions>
            </Card>
          ))}
        </Section>
      )}
    </AdminScreen>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
