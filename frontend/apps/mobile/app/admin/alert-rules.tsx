/**
 * Admin mode → Your admin alerts. Everyone on the team: choose which admin
 * alerts reach this account, set quiet hours (Lagos time; urgent alerts still
 * come through), send yourself a test and see what was sent and opened.
 * Super admins also edit the role-based mapping (which roles get which event,
 * urgent sound, escalation after N minutes to another role) and per-person
 * overrides. The database applies changes immediately and audits them.
 */
import { useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { showToast } from "../../src/components/ui/dialog";
import { spacing } from "../../src/theme";
import { supabase } from "../../src/lib/supabase";
import { haptic } from "../../src/lib/haptics";
import { useAuth } from "../../src/stores/auth";
import { adminErrorText, staffRows, staffRpc } from "../../src/features/admin/api";
import { fetchStaffRoles } from "../../src/features/admin/queries";
import { Actions, AdminGate, AdminScreen, Card, Empty, Failed, Loading, Meta, Pill, Section, Segmented, ToggleRow, when } from "../../src/features/admin/ui";
import { Choice, Field } from "../../src/features/admin/form";

type EventRow = { key: string; label: string; description: string | null; urgent: boolean; sort_order: number };
type RuleRow = { event_key: string; role_id: string; enabled: boolean; urgent: boolean; escalate_after_minutes: number | null; escalate_role_id: string | null };
type Prefs = { muted_events: string[]; quiet_start: string | null; quiet_end: string | null };
type LogRow = { id: number; event_key: string; title: string; ref: string | null; urgent: boolean; pushed: boolean; repeats: number; escalated: boolean; sent_at: string; opened_at: string | null };
type OverrideRow = { event_key: string; user_id: string; enabled: boolean };
type StaffRow = { user_id: string; email: string; is_active: boolean; role_ids: string[] };

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export default function AdminAlertRules() {
  return (
    <AdminGate>
      <AlertRules />
    </AdminGate>
  );
}

async function fetchMine(userId: string) {
  const db = supabase();
  const [events, prefs, log, superAdmin] = await Promise.all([
    staffRows<EventRow>(db.from("admin_notification_events").select("key,label,description,urgent,sort_order").order("sort_order").limit(100) as never),
    staffRows<Prefs>(db.from("admin_notification_prefs").select("muted_events,quiet_start,quiet_end").eq("user_id", userId).limit(1) as never),
    staffRows<LogRow>(db.from("admin_notification_log").select("id,event_key,title,ref,urgent,pushed,repeats,escalated,sent_at,opened_at").eq("user_id", userId).order("sent_at", { ascending: false }).limit(30) as never),
    staffRpc<boolean>("staff_is_super_admin").catch(() => false),
  ]);
  return { events, prefs: prefs[0] ?? { muted_events: [], quiet_start: null, quiet_end: null }, log, superAdmin: superAdmin === true };
}

function AlertRules() {
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const data = useQuery({ queryKey: ["admin", "alert-rules", userId], queryFn: () => fetchMine(userId), enabled: Boolean(userId) });
  const [tab, setTab] = useState<"mine" | "rules" | "people">("mine");
  if (data.isLoading) return <AdminScreen title="Your admin alerts"><Loading /></AdminScreen>;
  if (data.error || !data.data) return <AdminScreen title="Your admin alerts"><Failed error={data.error} onRetry={() => void data.refetch()} /></AdminScreen>;
  const { events, superAdmin } = data.data;
  return (
    <AdminScreen title="Your admin alerts" subtitle="What reaches this account, and when" onRefresh={() => data.refetch()}>
      {superAdmin ? (
        <Segmented swipe value={tab} onChange={setTab} options={[{ value: "mine", label: "Mine" }, { value: "rules", label: "Role rules" }, { value: "people", label: "People" }]} />
      ) : null}
      {tab === "mine" || !superAdmin ? <Mine data={data.data} onSaved={() => void data.refetch()} /> : tab === "rules" ? <Rules events={events} /> : <People events={events} />}
    </AdminScreen>
  );
}

function Mine({ data, onSaved }: { data: Awaited<ReturnType<typeof fetchMine>>; onSaved: () => void }) {
  const [muted, setMuted] = useState<string[]>(data.prefs.muted_events ?? []);
  const [quietStart, setQuietStart] = useState((data.prefs.quiet_start ?? "").slice(0, 5));
  const [quietEnd, setQuietEnd] = useState((data.prefs.quiet_end ?? "").slice(0, 5));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setError(null);
    const quiet = Boolean(quietStart || quietEnd);
    if (quiet && (!HHMM.test(quietStart) || !HHMM.test(quietEnd))) return setError("Write quiet hours as HH:MM, for example 22:00 and 06:30 — or leave both empty.");
    setBusy("save");
    try {
      await staffRpc("staff_notification_prefs_save", { p_muted: muted, p_quiet_start: quiet ? quietStart : null, p_quiet_end: quiet ? quietEnd : null });
      haptic.success();
      showToast("Alert settings saved", { icon: "checkmark-circle" });
      onSaved();
    } catch (e) {
      setError(adminErrorText(e));
    } finally {
      setBusy(null);
    }
  };
  const test = async () => {
    setBusy("test");
    try {
      const sent = await staffRpc<number>("staff_notify_test");
      showToast(sent ? "Test sent — it should arrive in a few seconds" : "Nothing was sent: turn on Test notification or check this phone's alerts", { icon: sent ? "notifications" : "alert-circle" });
      onSaved();
    } catch (e) {
      showToast(adminErrorText(e), { icon: "alert-circle" });
    } finally {
      setBusy(null);
    }
  };
  return (
    <>
      <Section title="Alerts for me" note="Which roles get an alert is set by a super admin. Here you can turn off the ones you do not want.">
        {data.events.map((event) => (
          <ToggleRow
            key={event.key}
            label={`${event.label}${event.urgent ? " (urgent)" : ""}`}
            note={event.description ?? undefined}
            value={!muted.includes(event.key)}
            onChange={(on) => setMuted((list) => (on ? list.filter((k) => k !== event.key) : [...list, event.key]))}
          />
        ))}
      </Section>
      <Section title="Quiet hours" note="Lagos time. Alerts during quiet hours wait in the Notification Center without a sound; urgent alerts still ring.">
        <View style={styles.row}>
          <View style={styles.flex}><Field label="From" value={quietStart} onChangeText={setQuietStart} placeholder="22:00" maxLength={5} keyboardType="numbers-and-punctuation" /></View>
          <View style={styles.flex}><Field label="To" value={quietEnd} onChangeText={setQuietEnd} placeholder="06:30" maxLength={5} keyboardType="numbers-and-punctuation" /></View>
        </View>
      </Section>
      {error ? <AppText variant="small" tone="danger">{error}</AppText> : null}
      <Actions>
        <Button label="Save" icon="checkmark" loading={busy === "save"} disabled={Boolean(busy)} onPress={() => void save()} />
        <Button label="Send me a test" icon="notifications-outline" variant="secondary" loading={busy === "test"} disabled={Boolean(busy)} onPress={() => void test()} />
      </Actions>
      <Section title="Recently sent to me" count={data.log.length}>
        {data.log.length ? data.log.map((row) => (
          <Card key={row.id}>
            <View style={styles.between}>
              <AppText variant="subtitle" style={styles.flex} numberOfLines={2}>{row.title}</AppText>
              <Pill label={row.opened_at ? "Opened" : "Not opened"} tone={row.opened_at ? "success" : row.urgent ? "danger" : "neutral"} />
            </View>
            <Meta>{[when(row.sent_at), row.ref, row.pushed ? "pushed" : "in-app only", row.repeats ? `reminded ${row.repeats}x` : null, row.escalated ? "escalated" : null].filter(Boolean).join(" · ")}</Meta>
          </Card>
        )) : <Empty icon="notifications-off-outline" title="Nothing sent yet" note="Use Send me a test to check this phone." />}
      </Section>
    </>
  );
}

function Rules({ events }: { events: EventRow[] }) {
  const client = useQueryClient();
  const roles = useQuery({ queryKey: ["admin", "staff-roles"], queryFn: fetchStaffRoles, staleTime: 60_000 });
  const rules = useQuery({ queryKey: ["admin", "alert-rules", "matrix"], queryFn: () => staffRows<RuleRow>(supabase().from("admin_notification_rules").select("event_key,role_id,enabled,urgent,escalate_after_minutes,escalate_role_id").limit(2000) as never) });
  const [eventKey, setEventKey] = useState(events[0]?.key ?? "");
  if (roles.isLoading || rules.isLoading) return <Loading />;
  if (rules.error) return <Failed error={rules.error} onRetry={() => void rules.refetch()} />;
  const event = events.find((e) => e.key === eventKey);
  return (
    <>
      <Choice label="Event" value={eventKey} onChange={setEventKey} options={events.map((e) => ({ value: e.key, label: e.label }))} />
      {event?.description ? <Meta>{event.description}</Meta> : null}
      {(roles.data ?? []).map((role) => (
        <RuleEditor
          key={`${eventKey}-${role.id}`}
          eventKey={eventKey}
          roleId={role.id}
          roleName={role.name}
          roles={roles.data ?? []}
          rule={(rules.data ?? []).find((r) => r.event_key === eventKey && r.role_id === role.id) ?? null}
          onSaved={() => void client.invalidateQueries({ queryKey: ["admin", "alert-rules", "matrix"] })}
        />
      ))}
    </>
  );
}

function RuleEditor({ eventKey, roleId, roleName, roles, rule, onSaved }: { eventKey: string; roleId: string; roleName: string; roles: Array<{ id: string; name: string }>; rule: RuleRow | null; onSaved: () => void }) {
  const [enabled, setEnabled] = useState(rule?.enabled ?? false);
  const [urgent, setUrgent] = useState(rule?.urgent ?? false);
  const [minutes, setMinutes] = useState(rule?.escalate_after_minutes ? String(rule.escalate_after_minutes) : "");
  const [escalateTo, setEscalateTo] = useState(rule?.escalate_role_id ?? "");
  const [busy, setBusy] = useState(false);
  const dirty = enabled !== (rule?.enabled ?? false) || urgent !== (rule?.urgent ?? false) || minutes !== (rule?.escalate_after_minutes ? String(rule.escalate_after_minutes) : "") || escalateTo !== (rule?.escalate_role_id ?? "");
  const save = async () => {
    const mins = minutes ? Number(minutes) : null;
    if (mins !== null && (!Number.isInteger(mins) || mins < 5 || mins > 10080)) return showToast("Escalation must be between 5 minutes and 7 days (10080).", { icon: "alert-circle" });
    if (mins !== null && !escalateTo) return showToast("Choose who the alert escalates to.", { icon: "alert-circle" });
    setBusy(true);
    try {
      await staffRpc("staff_notification_rule_save", { p_event: eventKey, p_role_id: roleId, p_enabled: enabled, p_urgent: urgent, p_escalate_minutes: mins, p_escalate_role: mins ? escalateTo : null });
      showToast(`${roleName} updated`, { icon: "checkmark-circle" });
      onSaved();
    } catch (e) {
      showToast(adminErrorText(e), { icon: "alert-circle" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <ToggleRow label={roleName} note={enabled ? "Gets this alert" : "Does not get this alert"} value={enabled} onChange={setEnabled} />
      {enabled ? (
        <>
          <ToggleRow label="Urgent sound" note="Rings even in quiet hours and repeats until opened." value={urgent} onChange={setUrgent} />
          <Field label="Escalate if not opened after (minutes)" value={minutes} onChangeText={(v) => setMinutes(v.replace(/\D/g, ""))} keyboardType="number-pad" maxLength={5} placeholder="Leave empty for no escalation" />
          {minutes ? <Choice label="Escalate to" value={escalateTo} onChange={setEscalateTo} options={[{ value: "", label: "Choose" }, ...roles.filter((r) => r.id !== roleId).map((r) => ({ value: r.id, label: r.name }))]} /> : null}
        </>
      ) : null}
      {dirty ? <Actions><Button label="Save" size="sm" loading={busy} onPress={() => void save()} /></Actions> : null}
    </Card>
  );
}

function People({ events }: { events: EventRow[] }) {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<StaffRow | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim().slice(0, 100)), 400);
    return () => clearTimeout(timer);
  }, [query]);
  const staff = useQuery({ queryKey: ["admin", "staff", search], queryFn: () => staffRpc<StaffRow[]>("staff_role_staff_directory", { p_search: search, p_limit: 30 }) });
  const overrides = useQuery({
    queryKey: ["admin", "alert-overrides", picked?.user_id],
    queryFn: () => staffRows<OverrideRow>(supabase().from("admin_notification_overrides").select("event_key,user_id,enabled").eq("user_id", picked!.user_id).limit(200) as never),
    enabled: Boolean(picked),
  });
  const map = useMemo(() => new Map((overrides.data ?? []).map((o) => [o.event_key, o.enabled])), [overrides.data]);
  const [busy, setBusy] = useState<string | null>(null);
  const set = async (eventKey: string, enabled: boolean | null) => {
    if (!picked) return;
    setBusy(eventKey);
    try {
      await staffRpc("staff_notification_override_save", { p_event: eventKey, p_user_id: picked.user_id, p_enabled: enabled });
      await overrides.refetch();
    } catch (e) {
      showToast(adminErrorText(e), { icon: "alert-circle" });
    } finally {
      setBusy(null);
    }
  };
  if (picked) {
    return (
      <>
        <Card>
          <AppText variant="subtitle">{picked.email}</AppText>
          <Meta>Overrides win over the role rules for this person only. "Role rule" follows the mapping.</Meta>
          <Actions><Button label="Choose someone else" size="sm" variant="ghost" onPress={() => setPicked(null)} /></Actions>
        </Card>
        {overrides.isLoading ? <Loading /> : events.map((event) => {
          const value = map.has(event.key) ? (map.get(event.key) ? "on" : "off") : "role";
          return (
            <Choice
              key={event.key}
              label={event.label}
              value={value}
              onChange={(v) => void set(event.key, v === "role" ? null : v === "on")}
              options={[{ value: "role", label: "Role rule" }, { value: "on", label: "Always" }, { value: "off", label: "Never" }]}
            />
          );
        })}
      </>
    );
  }
  return (
    <>
      <Field label="Find a team member" value={query} onChangeText={setQuery} placeholder="Email" autoCapitalize="none" />
      {staff.isLoading ? <Loading /> : staff.error ? <Failed error={staff.error} onRetry={() => void staff.refetch()} /> : (Array.isArray(staff.data) ? staff.data : []).filter((s) => s.is_active).map((row) => (
        <Card key={row.user_id}>
          <View style={styles.between}>
            <AppText variant="subtitle" style={styles.flex} numberOfLines={1}>{row.email}</AppText>
            <Button label="Overrides" size="sm" variant="secondary" onPress={() => setPicked(row)} />
          </View>
        </Card>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: "row", gap: spacing.md },
  between: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
