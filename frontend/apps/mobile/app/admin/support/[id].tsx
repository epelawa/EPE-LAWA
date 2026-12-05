/**
 * Admin mode → one support ticket: the conversation, a reply box (emailed to
 * the requester, or kept as an internal note) and status / priority controls.
 */
import { useState } from "react";
import { Linking, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AppText } from "../../../src/components/ui/text";
import { Button } from "../../../src/components/ui/button";
import { TextField } from "../../../src/components/ui/text-field";
import { showToast } from "../../../src/components/ui/dialog";
import { haptic } from "../../../src/lib/haptics";
import { adminAction, adminErrorText, staffRpc } from "../../../src/features/admin/api";
import { ADMIN_KEY } from "../../../src/features/admin/queries";
import { AUTHOR, SUPPORT_CATEGORY, SUPPORT_PRIORITY, SUPPORT_STATUS, priorityTone, statusInfo, type SupportStatusKey, type Ticket, type TicketMessage } from "../../../src/features/admin/support";
import { AdminGate, AdminScreen, Banner, Card, Empty, Failed, Loading, Meta, Pill, Section, Segmented, ToggleRow, adminStyles, when } from "../../../src/features/admin/ui";

const UUID = /^[0-9a-f-]{36}$/i;

export default function AdminTicket() {
  return (
    <AdminGate capability="moderation.review">
      <TicketScreen />
    </AdminGate>
  );
}

function TicketScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = typeof params.id === "string" && UUID.test(params.id) ? params.id : null;
  const client = useQueryClient();
  const ticket = useQuery({
    queryKey: ["admin", "ticket", id],
    queryFn: () => staffRpc<{ ticket: Ticket; messages: TicketMessage[] } | null>("staff_support_get", { p_id: id }),
    enabled: id !== null,
  });
  const [body, setBody] = useState("");
  const [internal, setInternal] = useState(false);
  const [resolve, setResolve] = useState(false);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  if (!id) return <AdminScreen title="Ticket"><Empty icon="help-circle-outline" title="This ticket link is not valid" /></AdminScreen>;
  if (ticket.isLoading) return <AdminScreen title="Ticket"><Loading /></AdminScreen>;
  if (ticket.error) return <AdminScreen title="Ticket"><Failed error={ticket.error} onRetry={() => void ticket.refetch()} /></AdminScreen>;
  const data = ticket.data;
  if (!data?.ticket) return <AdminScreen title="Ticket"><Empty icon="help-circle-outline" title="Ticket not found" note="It may have been deleted." /></AdminScreen>;
  const t = data.ticket;
  const status = statusInfo(t.status);
  const refresh = async () => {
    await Promise.all([ticket.refetch(), client.invalidateQueries({ queryKey: ["admin", "support"] }), client.invalidateQueries({ queryKey: ADMIN_KEY })]);
  };

  async function send() {
    setSending(true);
    setNotice(null);
    try {
      const result = await adminAction("support.reply", { id, body: body.trim(), internal, status: internal ? "" : resolve ? "resolved" : "awaiting_customer" });
      setNotice({ tone: result.ok ? "success" : "danger", text: result.message ?? (result.ok ? "Sent." : "Not sent.") });
      if (result.ok) {
        haptic.success();
        setBody("");
        setResolve(false);
        await refresh();
      }
    } catch (error) {
      setNotice({ tone: "danger", text: adminErrorText(error) });
    } finally {
      setSending(false);
    }
  }

  async function update(change: { status?: SupportStatusKey; priority?: string; assignMe?: boolean }) {
    try {
      await staffRpc("staff_support_update", { p_id: id, p_status: change.status ?? null, p_priority: change.priority ?? null, p_category: null, p_assign_me: change.assignMe === true });
      haptic.select();
      showToast("Ticket updated", { icon: "checkmark-circle-outline" });
      await refresh();
    } catch (error) {
      showToast(adminErrorText(error), { icon: "alert-circle-outline" });
    }
  }

  return (
    <AdminScreen title={t.reference} subtitle={t.subject} onRefresh={refresh}>
      <Card>
        <View style={adminStyles.wrap}>
          <Pill label={status.label} tone={status.tone} />
          <Pill label={t.priority} tone={priorityTone(t.priority)} />
          <Pill label={SUPPORT_CATEGORY[t.category] ?? "General"} />
          {t.needs_human ? <Pill label="Needs staff" tone="danger" /> : null}
          {t.assigned_to ? <Pill label="Assigned" tone="info" icon="person-outline" /> : null}
        </View>
        <AppText variant="subtitle">{t.requester_name}</AppText>
        <AppText variant="small" tone="accent" onPress={() => void Linking.openURL(`mailto:${t.requester_email}?subject=${encodeURIComponent(`[${t.reference}] ${t.subject}`)}`)}>{t.requester_email}</AppText>
        <Meta>Opened {when(t.created_at)}</Meta>
        {t.ai_summary ? <Banner tone="info" text={`AI summary: ${t.ai_summary}`} /> : null}
      </Card>

      <Section title="Conversation" count={data.messages.length}>
        {data.messages.map((message) => (
          <Card key={message.id} tone={message.internal ? "warning" : message.author_kind === "customer" ? undefined : "info"}>
            <Meta>{AUTHOR[message.author_kind] ?? message.author_kind}{message.author_email ? ` (${message.author_email})` : ""}{message.internal ? " · internal note" : ""} · {when(message.created_at)}</Meta>
            <AppText variant="body" selectable>{message.body}</AppText>
          </Card>
        ))}
      </Section>

      <Section title="Reply">
        <Card>
          {notice ? <Banner tone={notice.tone} text={notice.text} onClose={() => setNotice(null)} /> : null}
          <TextField label={internal ? "Internal note (staff only)" : "Reply to the requester"} value={body} onChangeText={setBody} multiline maxLength={8000} placeholder={internal ? "Checked the logs; waiting for…" : "Hello, thank you for writing…"} />
          <ToggleRow label="Internal note" note="Not emailed; only staff see it" value={internal} onChange={setInternal} />
          {!internal ? <ToggleRow label="Mark as resolved" note="Otherwise it waits for the requester's answer" value={resolve} onChange={setResolve} /> : null}
          <Button label={internal ? "Save note" : "Send reply"} icon={internal ? "document-text-outline" : "send"} loading={sending} disabled={body.trim().length < 2 || sending} onPress={() => void send()} fullWidth />
        </Card>
      </Section>

      <Section title="Ticket settings">
        <Card>
          <Meta>Status</Meta>
          <View style={adminStyles.wrap}>
            {SUPPORT_STATUS.map((entry) => (
              <Button key={entry.key} label={entry.label} size="sm" variant={entry.key === t.status ? "primary" : "secondary"} disabled={entry.key === t.status} onPress={() => void update({ status: entry.key })} />
            ))}
          </View>
          <Meta>Priority</Meta>
          <Segmented value={(SUPPORT_PRIORITY as readonly string[]).includes(t.priority) ? t.priority : "normal"} onChange={(priority) => void update({ priority })} options={SUPPORT_PRIORITY.map((p) => ({ value: p, label: p[0].toUpperCase() + p.slice(1) }))} />
          {!t.assigned_to ? <Button label="Assign to me" icon="person-add-outline" size="sm" variant="secondary" onPress={() => void update({ assignMe: true })} /> : null}
        </Card>
      </Section>
    </AdminScreen>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../../src/components/ui/route-error";
