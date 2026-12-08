/**
 * Admin mode → Radio. Programmes and the weekly schedule: add, edit, publish
 * (with a rights note), withdraw and delete — the website's own radio actions.
 */
import { useState } from "react";
import { View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "../../src/lib/supabase";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { confirmDialog } from "../../src/components/ui/dialog";
import { staffRows } from "../../src/features/admin/api";
import { Actions, AdminGate, AdminScreen, Card, DraftRestored, Empty, Failed, Loading, Meta, Pill, Section, Segmented, adminStyles } from "../../src/features/admin/ui";
import { useFormDraft } from "../../src/lib/form-drafts";
import { Choice, Field, useWebAction } from "../../src/features/admin/form";

type Programme = { id: string; name: string; description: string | null; publication_status: string; revision: number };
type Slot = { id: string; programme_id: string; day_of_week: number; starts_at: string; ends_at: string; note: string | null; publication_status: string; revision: number };
type Status = "draft" | "published" | "withdrawn";
const KEY = ["admin", "radio"] as const;
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const STATUS_OPTIONS = [{ value: "draft", label: "Draft" }, { value: "published", label: "Published" }, { value: "withdrawn", label: "Withdrawn" }] as const;
const hhmm = (value: string) => value.slice(0, 5);

export default function AdminRadio() {
  return (
    <AdminGate capability="radio.manage">
      <Radio />
    </AdminGate>
  );
}

function Radio() {
  const [tab, setTab] = useState<"programmes" | "schedule">("programmes");
  const data = useQuery({
    queryKey: KEY,
    queryFn: async () => {
      const [programmes, schedule] = await Promise.all([
        staffRows<Programme>(supabase().from("programmes").select("id,name,description,publication_status,revision").order("name").limit(200) as never),
        staffRows<Slot>(supabase().from("radio_schedule").select("id,programme_id,day_of_week,starts_at,ends_at,note,publication_status,revision").order("day_of_week").order("starts_at").limit(500) as never),
      ]);
      return { programmes, schedule };
    },
  });
  const [editing, setEditing] = useState<string | null>(null);
  const programmes = data.data?.programmes ?? [];
  return (
    <AdminScreen title="Radio" subtitle="Programmes and the weekly schedule" onRefresh={() => data.refetch()}>
      <Segmented swipe dirty={Boolean(editing)} value={tab} onChange={(v) => { setTab(v); setEditing(null); }} options={[{ value: "programmes", label: "Programmes", count: programmes.length }, { value: "schedule", label: "Schedule", count: data.data?.schedule.length }]} />
      {data.isLoading ? <Loading /> : data.error ? <Failed error={data.error} onRetry={() => void data.refetch()} /> : tab === "programmes" ? (
        <Section title="Programmes" action={<Button label="Add" size="sm" icon="add" onPress={() => setEditing("new")} />}>
          {editing === "new" ? <ProgrammeForm onClose={() => setEditing(null)} /> : null}
          {!programmes.length && editing !== "new" ? <Empty title="No programmes yet" /> : null}
          {programmes.map((p) => editing === p.id ? <ProgrammeForm key={p.id} programme={p} onClose={() => setEditing(null)} /> : (
            <Card key={p.id}>
              <View style={adminStyles.wrap}><Pill label={p.publication_status} tone={p.publication_status === "published" ? "success" : "neutral"} /></View>
              <AppText variant="subtitle">{p.name}</AppText>
              {p.description ? <AppText variant="small" tone="muted" numberOfLines={3}>{p.description}</AppText> : null}
              <Button label="Edit" size="sm" variant="secondary" icon="create-outline" onPress={() => setEditing(p.id)} />
            </Card>
          ))}
        </Section>
      ) : (
        <Section title="Weekly schedule" action={programmes.length ? <Button label="Add" size="sm" icon="add" onPress={() => setEditing("new")} /> : undefined}>
          {!programmes.length ? <Empty title="Add a programme first" /> : null}
          {editing === "new" ? <SlotForm programmes={programmes} onClose={() => setEditing(null)} /> : null}
          {data.data?.schedule.map((s) => editing === s.id ? <SlotForm key={s.id} slot={s} programmes={programmes} onClose={() => setEditing(null)} /> : (
            <Card key={s.id}>
              <View style={adminStyles.wrap}><Pill label={DAYS[s.day_of_week] ?? "?"} tone="info" /><Pill label={`${hhmm(s.starts_at)}–${hhmm(s.ends_at)}`} /><Pill label={s.publication_status} tone={s.publication_status === "published" ? "success" : "neutral"} /></View>
              <AppText variant="subtitle">{programmes.find((p) => p.id === s.programme_id)?.name ?? "Programme"}</AppText>
              {s.note ? <Meta>{s.note}</Meta> : null}
              <Button label="Edit" size="sm" variant="secondary" icon="create-outline" onPress={() => setEditing(s.id)} />
            </Card>
          ))}
        </Section>
      )}
    </AdminScreen>
  );
}

function ProgrammeForm({ programme, onClose }: { programme?: Programme; onClose: () => void }) {
  const [name, setName] = useState(programme?.name ?? "");
  const [description, setDescription] = useState(programme?.description ?? "");
  const [status, setStatus] = useState<Status>((programme?.publication_status as Status) ?? "draft");
  const [rights, setRights] = useState("");
  // Unsaved text survives leaving the app; back when this programme is opened again.
  const draft = useFormDraft(`admin-programme:${programme?.id ?? "new"}`, { name, description, rights }, (saved) => { setName(saved.name ?? ""); setDescription(saved.description ?? ""); setRights(saved.rights ?? ""); });
  const close = () => { draft.clear(); onClose(); };
  const { run, busy } = useWebAction([KEY]);
  const problem = !name.trim() ? "Give the programme a name." : status === "published" && rights.trim().length < 3 ? "Publishing needs a rights note (who owns the content)." : null;
  // Revision as opened: a newer save by someone else then fails with a conflict instead of being overwritten.
  const [opened] = useState(programme?.revision);
  const base = programme ? { id: programme.id, revision: String(opened) } : {};
  return (
    <Card tone="info">
      {draft.restored ? <DraftRestored onDiscard={draft.discard} /> : null}
      <Field label="Name" value={name} onChangeText={setName} maxLength={120} />
      <Field label="Description" value={description} onChangeText={setDescription} multiline maxLength={4000} />
      <Choice label="State" value={status} onChange={setStatus} options={STATUS_OPTIONS} />
      <Field label="Rights note" hint="Needed to publish." value={rights} onChangeText={setRights} maxLength={2000} placeholder="Produced in-house by EPE LAWA" />
      {problem ? <Meta>{problem}</Meta> : null}
      <Actions>
        <Button label="Save" size="sm" loading={busy === "save"} disabled={Boolean(problem) || Boolean(busy)} onPress={() => void run("radio.programme-save", { ...base, name: name.trim(), description: description.trim(), publication_status: status, rights_note: rights.trim() }, { tag: "save" }).then((r) => { if (r) close(); })} />
        <Button label="Cancel" size="sm" variant="ghost" onPress={close} />
        {programme ? <Button label="Delete" size="sm" variant="danger" loading={busy === "delete"} disabled={Boolean(busy)} onPress={() => void confirmDialog({ title: `Delete ${programme.name}?`, message: "This also removes its time slots from the weekly schedule. A programme with recorded episodes cannot be deleted.", confirmLabel: "Delete", destructive: true }).then(async (ok) => { if (ok && await run("radio.programme-delete", { ...base, kind: "programme" }, { tag: "delete" })) close(); })} /> : null}
      </Actions>
    </Card>
  );
}

function SlotForm({ slot, programmes, onClose }: { slot?: Slot; programmes: Programme[]; onClose: () => void }) {
  const [programmeId, setProgrammeId] = useState(slot?.programme_id ?? programmes[0]?.id ?? "");
  const [day, setDay] = useState(String(slot?.day_of_week ?? 1));
  const [starts, setStarts] = useState(slot ? hhmm(slot.starts_at) : "");
  const [ends, setEnds] = useState(slot ? hhmm(slot.ends_at) : "");
  const [note, setNote] = useState(slot?.note ?? "");
  const [status, setStatus] = useState<Status>((slot?.publication_status as Status) ?? "draft");
  const [rights, setRights] = useState("");
  const { run, busy } = useWebAction([KEY]);
  const time = /^\d{2}:\d{2}$/;
  const problem = !programmeId ? "Choose a programme." : !time.test(starts) || !time.test(ends) ? "Write times like 07:00." : status === "published" && rights.trim().length < 3 ? "Publishing needs a rights note." : null;
  const [opened] = useState(slot?.revision);
  const base = slot ? { id: slot.id, revision: String(opened) } : {};
  return (
    <Card tone="info">
      <Choice label="Programme" value={programmeId} onChange={setProgrammeId} options={programmes.map((p) => ({ value: p.id, label: p.name }))} />
      <Choice label="Day" value={day} onChange={setDay} options={DAYS.map((label, index) => ({ value: String(index), label: label.slice(0, 3) }))} />
      <View style={adminStyles.row}>
        <View style={{ flex: 1 }}><Field label="Starts" value={starts} onChangeText={setStarts} placeholder="07:00" keyboardType="numbers-and-punctuation" maxLength={5} /></View>
        <View style={{ flex: 1 }}><Field label="Ends" value={ends} onChangeText={setEnds} placeholder="09:00" keyboardType="numbers-and-punctuation" maxLength={5} /></View>
      </View>
      <Field label="Note (optional)" value={note} onChangeText={setNote} maxLength={1000} />
      <Choice label="State" value={status} onChange={setStatus} options={STATUS_OPTIONS} />
      <Field label="Rights note" hint="Needed to publish." value={rights} onChangeText={setRights} maxLength={2000} />
      {problem ? <Meta>{problem}</Meta> : null}
      <Actions>
        <Button label="Save" size="sm" loading={busy === "save"} disabled={Boolean(problem) || Boolean(busy)} onPress={() => void run("radio.schedule-save", { ...base, programme_id: programmeId, day_of_week: day, starts_at: starts, ends_at: ends, note: note.trim(), publication_status: status, rights_note: rights.trim() }, { tag: "save" }).then((r) => { if (r) onClose(); })} />
        <Button label="Cancel" size="sm" variant="ghost" onPress={onClose} />
        {slot ? <Button label="Delete" size="sm" variant="danger" loading={busy === "delete"} disabled={Boolean(busy)} onPress={() => void confirmDialog({ title: "Delete this time slot?", confirmLabel: "Delete", destructive: true }).then(async (ok) => { if (ok && await run("radio.schedule-delete", { ...base, kind: "schedule" }, { tag: "delete" })) onClose(); })} /> : null}
      </Actions>
    </Card>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
