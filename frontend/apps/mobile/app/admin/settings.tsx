/**
 * Admin mode → Website settings (owner and Super admins): the website's
 * Settings and Cron Jobs pages on the phone.
 *
 * - Website maintenance: pause the public website (staff pages and the app keep
 *   working); turning it on sends one push alert with an optional note.
 * - What is switched on: which services have every setting they need (names
 *   only — values are never shown or sent to the phone).
 * - Scheduled jobs: the latest runs of the server's timed jobs.
 */
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { colors, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { confirmDialog } from "../../src/components/ui/dialog";
import { Actions, AdminGate, AdminScreen, Banner, Card, Empty, Failed, Loading, Meta, Pill, Section, Segmented, when, type Tone } from "../../src/features/admin/ui";
import { Field, RowLink, useWebAction } from "../../src/features/admin/form";
import { webView } from "../../src/features/admin/web";

type Tile = { label: string; state: "ready" | "incomplete" | "optional" | "off"; detail: string; missing: string[] };
type CronRow = { id: string; job: string; status: string; startedAt: string; completedAt: string | null; ms: number | null; error: string | null };
type SettingsData = { owner?: boolean; maintenance: { enabled: boolean; revision: number } | null; tiles: Tile[]; cron: CronRow[] | null };

const KEY = ["admin", "site-settings"] as const;
const STATE: Record<Tile["state"], { label: string; tone: Tone }> = {
  ready: { label: "Ready", tone: "success" },
  incomplete: { label: "Needs setup", tone: "warning" },
  optional: { label: "Optional", tone: "neutral" },
  off: { label: "Off", tone: "neutral" },
};

export default function AdminSettings() {
  return (
    <AdminGate capability="admin.access">
      <SettingsScreen />
    </AdminGate>
  );
}

function SettingsScreen() {
  const router = useRouter();
  const [tab, setTab] = useState<"site" | "jobs">("site");
  const settings = useQuery({ queryKey: KEY, queryFn: () => webView<SettingsData>("view.settings") });
  const data = settings.data;
  const ready = data?.tiles.filter((tile) => tile.state === "ready").length ?? 0;
  return (
    <AdminScreen title="Website settings" subtitle={data ? `${ready} of ${data.tiles.length} systems ready` : "Maintenance and status"} onRefresh={() => settings.refetch()}>
      {settings.isLoading ? <Loading /> : settings.error || !data ? <Failed error={settings.error} onRetry={() => void settings.refetch()} /> : (
        <>
          <Segmented swipe value={tab} onChange={setTab} options={[{ value: "site", label: "Website" }, { value: "jobs", label: "Scheduled jobs", count: data.cron?.filter((row) => row.status === "failed" || row.status === "timeout").length || undefined }]} />
          {tab === "site" ? (
            <>
              <Maintenance state={data.maintenance} />
              <Section title="What is switched on" note="Shows whether each setting is present; values are never shown here.">
                {data.tiles.map((tile) => (
                  <Card key={tile.label}>
                    <View style={styles.row}>
                      <AppText variant="subtitle" style={styles.flex}>{tile.label}</AppText>
                      <Pill label={STATE[tile.state].label} tone={STATE[tile.state].tone} />
                    </View>
                    <Meta>{tile.detail}</Meta>
                    {tile.missing.length && tile.state !== "ready" ? <AppText variant="caption">Set in the hosting environment: {tile.missing.join(", ")}</AppText> : null}
                  </Card>
                ))}
              </Section>
              {data.owner ? <OwnerAuthority /> : null}
              <Section title="More settings">
                <Card>
                  <RowLink title="App updates" note="Latest version, must-update minimum, iPhone store policy" right={<Ionicons name="chevron-forward" size={16} color={colors.silver} />} onPress={() => router.push("/admin/app-update" as Href)} />
                  <RowLink title="Communication emails" note="Private birthdays and check-in delivery controls" right={<Ionicons name="chevron-forward" size={16} color={colors.silver} />} onPress={() => router.push("/admin/communication" as Href)} />
                  <RowLink title="AI desk" note="Run now, provider keys, models and schedules" right={<Ionicons name="chevron-forward" size={16} color={colors.silver} />} onPress={() => router.push("/admin/ai-desk" as Href)} />
                  <RowLink title="Stores" note="Store fee and payment options" right={<Ionicons name="chevron-forward" size={16} color={colors.silver} />} onPress={() => router.push("/admin/stores" as Href)} />
                </Card>
              </Section>
            </>
          ) : <CronList rows={data.cron} />}
        </>
      )}
    </AdminScreen>
  );
}

function Maintenance({ state }: { state: SettingsData["maintenance"] }) {
  const { run, busy } = useWebAction([KEY]);
  const [note, setNote] = useState("");
  if (!state) return <Banner tone="warning" text="Maintenance control is not available on this deployment." />;
  const turn = async (on: boolean) => {
    const ok = await confirmDialog(on
      ? { title: "Pause the public website?", message: "Readers see a maintenance page. Staff pages and the app keep working, and everyone with alerts on gets one push notification.", confirmLabel: "Turn on" }
      : { title: "Open the website again?", confirmLabel: "Turn off" });
    if (!ok) return;
    const result = await run("settings.maintenance", { enabled: on ? "true" : "false", revision: String(state.revision), note: on ? note.trim().slice(0, 160) : "" }, { tag: "maintenance" });
    if (result) setNote("");
  };
  return (
    <Card tone={state.enabled ? "warning" : undefined}>
      <View style={styles.row}>
        <Ionicons name="construct-outline" size={22} color={colors.royalSteel} />
        <AppText variant="subtitle" style={styles.flex}>Website maintenance</AppText>
        <Pill label={state.enabled ? "On" : "Off"} tone={state.enabled ? "warning" : "success"} />
      </View>
      <Meta>Pause the public website while improvements are underway. Staff pages and the app keep working.</Meta>
      {!state.enabled ? <Field label="Note for the alert (optional)" value={note} onChangeText={setNote} maxLength={160} placeholder="Back by 6 pm" /> : null}
      <Actions>
        <Button label={state.enabled ? "Turn maintenance off" : "Turn maintenance on"} icon={state.enabled ? "play-outline" : "pause-outline"} variant={state.enabled ? "primary" : "secondary"} loading={busy === "maintenance"} onPress={() => void turn(!state.enabled)} />
      </Actions>
    </Card>
  );
}

/** The owner's own safety switch after a session, role or database reset (website: Settings → Owner authority). */
function OwnerAuthority() {
  const { run, busy } = useWebAction([KEY]);
  return (
    <Card>
      <View style={styles.row}>
        <Ionicons name="shield-checkmark-outline" size={22} color={colors.royalSteel} />
        <AppText variant="subtitle" style={styles.flex}>Owner authority</AppText>
      </View>
      <Meta>Restore the full Owner capability set to your account. Handy after a session, role or database reset.</Meta>
      <Actions>
        <Button label="Restore full owner authority" size="sm" variant="secondary" loading={busy === "authority"} onPress={() => void run("settings.owner-authority", {}, { tag: "authority" })} />
      </Actions>
    </Card>
  );
}

function duration(ms: number | null): string {
  if (ms === null || ms === undefined) return "";
  return ms < 1000 ? `${ms} ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 60_000)} min`;
}

function CronList({ rows }: { rows: CronRow[] | null }) {
  if (rows === null) return <Banner tone="warning" text="Scheduled job history could not be loaded. Try again later." />;
  if (!rows.length) return <Empty icon="time-outline" title="No scheduled job history" note="Runs appear here once the server's timed jobs start." />;
  const failed = rows.filter((row) => row.status === "failed" || row.status === "timeout").length;
  return (
    <Section title="Latest runs" count={rows.length} note={failed ? `${failed} did not finish well.` : "All recent runs finished."}>
      {rows.map((row) => (
        <Card key={row.id} tone={row.status === "failed" || row.status === "timeout" ? "danger" : undefined}>
          <View style={styles.row}>
            <AppText variant="subtitle" style={styles.flex} numberOfLines={1}>{row.job}</AppText>
            <Pill label={row.status} tone={row.status === "success" ? "success" : row.status === "started" ? "info" : "danger"} />
          </View>
          <Meta>{when(row.startedAt)}{row.ms !== null ? ` · ${duration(row.ms)}` : ""}</Meta>
          {row.error ? <AppText variant="caption" tone="danger">{row.error}</AppText> : null}
        </Card>
      ))}
    </Section>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
