import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { showToast } from "../../src/components/ui/dialog";
import { haptic } from "../../src/lib/haptics";
import { adminErrorText, staffRpc } from "../../src/features/admin/api";
import { Actions, AdminGate, AdminScreen, Banner, Card, Failed, Loading, Meta, Section, ToggleRow } from "../../src/features/admin/ui";
import { Field } from "../../src/features/admin/form";
import {
  communicationAdminPayload,
  communicationAdminProblem,
  type CommunicationAdminForm,
} from "../../src/features/settings/communication-core";

type CommunicationSettings = {
  birthday_enabled: boolean;
  checkin_enabled: boolean;
  daily_limit: number;
  birthday_messages: string[];
  checkin_messages: string[];
};

type CommunicationData = { fullAdmin: boolean; settings: CommunicationSettings | null };

const KEY = ["admin", "communication"] as const;

async function loadCommunication(): Promise<CommunicationData> {
  const fullAdmin = await staffRpc<boolean>("staff_full_admin");
  if (!fullAdmin) return { fullAdmin: false, settings: null };
  return { fullAdmin: true, settings: await staffRpc<CommunicationSettings>("member_communication_admin_get") };
}

function formFromSettings(settings: CommunicationSettings): CommunicationAdminForm {
  return {
    birthdayEnabled: settings.birthday_enabled === true,
    checkinEnabled: settings.checkin_enabled === true,
    dailyLimit: String(settings.daily_limit ?? 50),
    birthdayMessages: Array.isArray(settings.birthday_messages) ? settings.birthday_messages.join("\n") : "",
    checkinMessages: Array.isArray(settings.checkin_messages) ? settings.checkin_messages.join("\n") : "",
  };
}

export default function AdminCommunication() {
  return <AdminGate><CommunicationSettingsScreen /></AdminGate>;
}

function CommunicationSettingsScreen() {
  const query = useQuery({ queryKey: KEY, queryFn: loadCommunication });
  if (query.isLoading) return <AdminScreen title="Communication settings"><Loading /></AdminScreen>;
  if (query.error || !query.data) return <AdminScreen title="Communication settings"><Failed error={query.error} onRetry={() => void query.refetch()} /></AdminScreen>;
  const data = query.data;
  if (!data.fullAdmin || !data.settings) return <AdminScreen title="Communication settings"><Banner tone="warning" text="Only the owner and full administrators can manage communication settings." /></AdminScreen>;
  return <AdminScreen title="Communication settings" subtitle="Private birthday and check-in emails" onRefresh={() => query.refetch()}><CommunicationForm initial={data.settings} onSaved={async () => { await query.refetch(); }} /></AdminScreen>;
}

function CommunicationForm({ initial, onSaved }: { initial: CommunicationSettings; onSaved: () => Promise<unknown> }) {
  const [form, setForm] = useState<CommunicationAdminForm>(() => formFromSettings(initial));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setForm(formFromSettings(initial)), [initial]);
  const change = (patch: Partial<CommunicationAdminForm>) => {
    setForm((current) => ({ ...current, ...patch }));
    setError(null);
  };
  const problem = communicationAdminProblem(form);
  const save = async () => {
    if (problem) { setError(problem); return; }
    setBusy(true);
    setError(null);
    try {
      await staffRpc("member_communication_admin_update", communicationAdminPayload(form));
      haptic.success();
      showToast("Communication settings saved. No email was sent.", { icon: "checkmark-circle-outline" });
      await onSaved();
    } catch (cause) {
      setError(adminErrorText(cause));
    } finally {
      setBusy(false);
    }
  };
  return <>
    <Section title="Delivery controls" note="The daily limit is shared by birthday and check-in attempts. Both channels are disabled by default.">
      <Card>
        <ToggleRow label="Birthday emails" note="Send only to members who saved a birth month and day and opted in." value={form.birthdayEnabled} disabled={busy} onChange={(birthdayEnabled) => change({ birthdayEnabled })} />
        <ToggleRow label="Check-in emails" note="Send only to confirmed members who opted in and have not unsubscribed." value={form.checkinEnabled} disabled={busy} onChange={(checkinEnabled) => change({ checkinEnabled })} />
        <Field label="Shared daily recipient limit (1–50)" value={form.dailyLimit} onChangeText={(dailyLimit) => change({ dailyLimit })} keyboardType="number-pad" maxLength={2} />
        <Meta>At 50 per day, the maximum is 350 recipient attempts per seven-day week. This is a cap, not a delivery guarantee.</Meta>
      </Card>
    </Section>
    <Section title="Birthday messages" note="One reviewed message per line, up to 10 messages and 500 characters each.">
      <Card><Field label="Birthday messages" value={form.birthdayMessages} onChangeText={(birthdayMessages) => change({ birthdayMessages })} multiline maxLength={6000} /></Card>
    </Section>
    <Section title="Check-in messages" note="One reviewed message per line, up to 10 messages and 500 characters each.">
      <Card><Field label="Check-in messages" value={form.checkinMessages} onChangeText={(checkinMessages) => change({ checkinMessages })} multiline maxLength={6000} /></Card>
    </Section>
    {error || problem ? <AppText variant="small" tone="danger" accessibilityLiveRegion="polite">{error ?? problem}</AppText> : null}
    <Actions><Button label="Save communication settings" icon="save-outline" loading={busy} disabled={busy} onPress={() => void save()} /></Actions>
    <Banner tone="warning" text="Saving does not apply the migration, configure Resend, schedule the cron endpoint or send a test email. Activation requires separate approval." />
  </>;
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
