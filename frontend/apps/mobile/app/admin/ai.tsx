/**
 * Admin mode → AI assistant (owner and Super admins). Chat with the newsroom AI
 * about stories and support tickets. When it proposes a change, Confirm or
 * Cancel it here; "Auto-confirm" lets it act without asking.
 */
import { useState } from "react";
import { View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { ADMIN_AI_STATUSES, RotatingStatus } from "../../src/components/ui/rotating-status";
import { confirmDialog } from "../../src/components/ui/dialog";
import { Actions, AdminGate, AdminScreen, Card, Empty, Failed, Loading, Meta, Section, when } from "../../src/features/admin/ui";
import { Field, useWebAction, YesNo } from "../../src/features/admin/form";
import { webView } from "../../src/features/admin/web";

type Message = { id: string; role: string; content: string; action_id: string | null; created_at: string };
type Action = { id: string; status: string; needs_confirm: boolean };
type Chat = { autoConfirm: boolean; messages: Message[]; actions: Action[] };
const KEY = ["admin", "ai-chat"] as const;

export default function AdminAi() {
  return (
    <AdminGate capability="admin.access">
      <Assistant />
    </AdminGate>
  );
}

function Assistant() {
  const chat = useQuery({ queryKey: KEY, queryFn: () => webView<Chat>("view.ai") });
  const [message, setMessage] = useState("");
  const { run, busy } = useWebAction([KEY]);
  const actions = new Map((chat.data?.actions ?? []).map((a) => [a.id, a]));
  const messages = chat.data?.messages ?? [];
  const lastPending = [...messages].reverse().find((m) => m.action_id && actions.get(m.action_id)?.status === "pending");
  return (
    <AdminScreen title="AI assistant" subtitle="Ask about stories and support tickets" onRefresh={() => chat.refetch()}>
      {chat.isLoading ? <Loading /> : chat.error ? <Failed error={chat.error} onRetry={() => void chat.refetch()} /> : (
        <>
          <Card>
            <YesNo label="Auto-confirm" note="Let the assistant make changes without asking you each time." value={chat.data?.autoConfirm ?? false} onChange={() => void run("ai.auto-confirm", {}, { tag: "auto" })} />
          </Card>
          <Section title="Conversation" count={messages.length} action={messages.length ? <Button label="Clear" size="sm" variant="ghost" onPress={() => void confirmDialog({ title: "Clear the conversation?", confirmLabel: "Clear", destructive: true }).then((ok) => { if (ok) void run("ai.clear", {}, { tag: "clear", success: "Conversation cleared" }); })} /> : undefined}>
            {!messages.length ? <Empty icon="sparkles-outline" title="Start by asking something" note="For example: “Summarise today's open support tickets”." /> : null}
            {messages.map((m) => (
              <Card key={m.id} tone={m.role === "user" ? "info" : undefined}>
                <Meta>{m.role === "user" ? "You" : m.role === "assistant" ? "Assistant" : m.role} · {when(m.created_at)}</Meta>
                <AppText variant="body" selectable>{m.content}</AppText>
                {m.action_id && m.id === lastPending?.id ? (
                  <Actions>
                    <Button label="Confirm" size="sm" icon="checkmark-circle-outline" loading={busy === "confirm"} disabled={Boolean(busy)} onPress={() => void run("ai.confirm", { actionId: m.action_id }, { tag: "confirm", success: "Done" })} />
                    <Button label="Cancel" size="sm" variant="ghost" loading={busy === "cancel"} disabled={Boolean(busy)} onPress={() => void run("ai.cancel", { actionId: m.action_id }, { tag: "cancel", success: "Cancelled" })} />
                  </Actions>
                ) : m.action_id && actions.get(m.action_id) ? <Meta>Change {actions.get(m.action_id)!.status}</Meta> : null}
              </Card>
            ))}
          </Section>
          <View style={{ gap: 8 }}>
            <Field label="Message" value={message} onChangeText={setMessage} multiline maxLength={2000} placeholder="Ask the assistant…" />
            {busy === "send" ? <RotatingStatus phrases={ADMIN_AI_STATUSES} /> : null}
            <Button label="Send" icon="send-outline" fullWidth loading={busy === "send"} disabled={message.trim().length < 2 || Boolean(busy)} onPress={() => void run("ai.send", { message: message.trim() }, { tag: "send", success: "Answered" }).then((r) => { if (r) setMessage(""); })} />
          </View>
        </>
      )}
    </AdminScreen>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
