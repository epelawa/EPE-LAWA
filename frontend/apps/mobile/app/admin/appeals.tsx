/**
 * Admin mode → Appeals. Members asking to undo a ban or a moderation decision.
 * Grant or deny with a short note the member sees.
 */
import { useState } from "react";
import { View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "../../src/lib/supabase";
import { AppText } from "../../src/components/ui/text";
import { showToast } from "../../src/components/ui/dialog";
import { haptic } from "../../src/lib/haptics";
import { staffRows, staffRpc } from "../../src/features/admin/api";
import { ADMIN_KEY } from "../../src/features/admin/queries";
import { Actions, AdminGate, AdminScreen, Card, Empty, Failed, Loading, Meta, Pill, ReasonAction, Section, Segmented, adminStyles, when } from "../../src/features/admin/ui";

type Appeal = { id: string; user_id: string; resource_type: string; statement: string; status: string; decision_note: string | null; created_at: string; updated_at: string };
type Person = { user_id: string; handle: string | null; display_name: string | null };

const COLUMNS = "id,user_id,resource_type,statement,status,decision_note,created_at,updated_at";

async function load(open: boolean): Promise<{ rows: Appeal[]; people: Map<string, Person> }> {
  const db = supabase();
  const base = db.from("moderation_appeals").select(COLUMNS);
  const rows = await staffRows<Appeal>((open ? base.eq("status", "open").order("created_at", { ascending: true }) : base.neq("status", "open").order("updated_at", { ascending: false })).limit(open ? 100 : 40) as never);
  const ids = [...new Set(rows.map((row) => row.user_id))];
  const people = ids.length ? await staffRows<Person>(db.from("profiles").select("user_id,handle,display_name").in("user_id", ids) as never).catch(() => []) : [];
  return { rows, people: new Map(people.map((p) => [p.user_id, p])) };
}

export default function AdminAppeals() {
  return (
    <AdminGate capability="moderation.review">
      <Appeals />
    </AdminGate>
  );
}

function Appeals() {
  const [tab, setTab] = useState<"open" | "decided">("open");
  const client = useQueryClient();
  const list = useQuery({ queryKey: ["admin", "appeals", tab], queryFn: () => load(tab === "open") });
  const decide = async (id: string, status: "granted" | "denied", note: string) => {
    await staffRpc("staff_decide_appeal", { p_appeal_id: id, p_status: status, p_note: note });
    haptic.success();
    showToast(status === "granted" ? "Appeal granted" : "Appeal denied", { icon: "checkmark-circle-outline" });
    await Promise.all([list.refetch(), client.invalidateQueries({ queryKey: ADMIN_KEY })]);
  };
  const rows = list.data?.rows ?? [];
  return (
    <AdminScreen title="Appeals" subtitle="Second looks at bans and removals" onRefresh={() => list.refetch()}>
      <Segmented swipe value={tab} onChange={setTab} options={[{ value: "open", label: "Waiting" }, { value: "decided", label: "Decided" }]} />
      {list.isLoading ? <Loading /> : list.error ? <Failed error={list.error} onRetry={() => void list.refetch()} /> : (
        <Section title={tab === "open" ? "Waiting for a decision" : "Recently decided"} note={tab === "open" ? "Oldest first. Your note is shown to the member." : undefined} count={rows.length}>
          {!rows.length ? <Empty title={tab === "open" ? "No appeals waiting" : "Nothing decided yet"} /> : null}
          {rows.map((appeal) => {
            const person = list.data?.people.get(appeal.user_id);
            const name = person?.display_name || (person?.handle ? `@${person.handle}` : "Member");
            return (
              <Card key={appeal.id}>
                <View style={adminStyles.wrap}>
                  <Pill label={appeal.resource_type === "member_ban" ? "Account ban" : "Content removal"} tone={appeal.resource_type === "member_ban" ? "danger" : "warning"} />
                  {appeal.status !== "open" ? <Pill label={appeal.status === "granted" ? "Granted" : "Denied"} tone={appeal.status === "granted" ? "success" : "neutral"} /> : null}
                </View>
                <AppText variant="subtitle">{name}</AppText>
                <View style={adminStyles.quote}><AppText variant="body">{appeal.statement}</AppText></View>
                {appeal.decision_note ? <Meta>Decision note: {appeal.decision_note}</Meta> : null}
                <Meta>{appeal.status === "open" ? `Opened ${when(appeal.created_at)}` : `Decided ${when(appeal.updated_at)}`}</Meta>
                {appeal.status === "open" ? (
                  <Actions>
                    <ReasonAction label="Grant" variant="primary" icon="checkmark-circle-outline" minLength={2} placeholder="We have lifted…" onSubmit={(note) => decide(appeal.id, "granted", note)} />
                    <ReasonAction label="Deny" variant="danger" icon="close-circle-outline" minLength={2} placeholder="The decision stands because…" onSubmit={(note) => decide(appeal.id, "denied", note)} />
                  </Actions>
                ) : null}
              </Card>
            );
          })}
        </Section>
      )}
    </AdminScreen>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
