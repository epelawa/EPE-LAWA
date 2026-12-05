/**
 * Admin mode → Recordings. Everything recorded in the last 30 days: publish a
 * replay for "Watch again" on the Live page, take it down, or delete it to stop
 * storage charges.
 */
import { StyleSheet, View } from "react-native";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CoverImage } from "../../src/components/ui/cover-image";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { confirmDialog, showToast } from "../../src/components/ui/dialog";
import { radius } from "../../src/theme";
import { adminAction, adminErrorText, type ActionResult } from "../../src/features/admin/api";
import { clock, formatBytes } from "../../src/features/admin/live/studio-core";
import { Actions, AdminGate, AdminScreen, Card, Empty, Failed, Loading, Meta, Pill, Section, adminStyles, when } from "../../src/features/admin/ui";

type Recording = { uid: string; title: string; created: string; duration: number; state: "ready" | "processing" | "live" | "error"; broadcastId: string | null; replay: boolean; sizeBytes: number | null; deletesAt: string | null; thumbnail: string | null };
type Listing = ActionResult & { configured?: boolean; recordings?: Recording[] };

export default function AdminRecordings() {
  return (
    <AdminGate capability="article.publish">
      <List />
    </AdminGate>
  );
}

function List() {
  const list = useQuery({ queryKey: ["admin", "recordings"], queryFn: () => adminAction<Listing>("live.recordings", {}, 30_000), staleTime: 15_000 });
  const change = useMutation({
    mutationFn: (input: { action: string; body: Record<string, unknown> }) => adminAction(input.action, input.body),
    onSuccess: (result) => {
      showToast(result.message ?? (result.ok ? "Done" : "That did not work"), { icon: result.ok ? "checkmark-circle-outline" : "alert-circle-outline" });
      void list.refetch();
    },
    onError: (error) => showToast(adminErrorText(error), { icon: "alert-circle-outline" }),
  });
  const rows = list.data?.recordings ?? [];
  return (
    <AdminScreen title="Recordings" subtitle="Replays for “Watch again” · kept 30 days" onRefresh={() => list.refetch()}>
      {list.isLoading ? <Loading /> : list.error || (list.data && !list.data.ok) ? <Failed error={list.error ?? new Error(list.data?.message)} onRetry={() => void list.refetch()} /> : (
        <Section title="Last 30 days" count={rows.length}>
          {list.data?.configured === false ? <Empty icon="cloud-offline-outline" title="Cloudflare Stream is not connected" note="Recordings appear once the owner finishes the setup." /> : null}
          {list.data?.configured !== false && !rows.length ? <Empty icon="film-outline" title="No recordings yet" note="Broadcasts with “Keep a recording” on are uploaded from the studio after the show." /> : null}
          {rows.map((rec) => (
            <Card key={rec.uid}>
              {rec.thumbnail ? <CoverImage uri={rec.thumbnail} style={styles.thumb} /> : null}
              <View style={adminStyles.row}>
                <Pill label={rec.state === "ready" ? "Ready" : rec.state === "error" ? "Failed" : "Processing"} tone={rec.state === "ready" ? "success" : rec.state === "error" ? "danger" : "warning"} />
                {rec.replay ? <Pill label="On “Watch again”" tone="info" icon="eye-outline" /> : null}
              </View>
              <AppText variant="subtitle" numberOfLines={2}>{rec.title}</AppText>
              <Meta>{when(rec.created)}{rec.duration ? ` · ${clock(rec.duration)}` : ""}{rec.sizeBytes ? ` · ${formatBytes(rec.sizeBytes)}` : ""}{rec.deletesAt ? ` · deleted ${when(rec.deletesAt)}` : ""}</Meta>
              <Actions>
                {rec.broadcastId ? (
                  <Button
                    label={rec.replay ? "Take down" : "Publish replay"}
                    size="sm"
                    variant={rec.replay ? "secondary" : "primary"}
                    disabled={change.isPending || (!rec.replay && rec.state !== "ready")}
                    onPress={() => change.mutate({ action: "live.replay", body: { uid: rec.uid, broadcastId: rec.broadcastId, on: !rec.replay } })}
                  />
                ) : null}
                <Button
                  label="Delete"
                  size="sm"
                  variant="ghost"
                  disabled={change.isPending}
                  onPress={() => void confirmDialog({ title: "Delete this recording?", message: "It is removed from Cloudflare and any replay is taken down. This cannot be undone.", confirmLabel: "Delete", destructive: true, icon: "trash-outline" }).then((ok) => { if (ok) change.mutate({ action: "live.recording-delete", body: { uid: rec.uid } }); })}
                />
              </Actions>
            </Card>
          ))}
        </Section>
      )}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  thumb: { width: "100%", aspectRatio: 16 / 9, borderRadius: radius.md },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
