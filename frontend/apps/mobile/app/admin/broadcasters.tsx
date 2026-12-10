/**
 * Admin mode → Broadcasters (DJs and presenters). The public on-air roster:
 * add a presenter with a photo, role and highlights, edit, publish, retire or
 * bring back — the website's own broadcaster actions, so the public
 * Broadcasters page and the app show the same roster.
 */
import { useState } from "react";
import { Image, ScrollView, StyleSheet, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { colors, radius, spacing } from "../../src/theme";
import { supabase } from "../../src/lib/supabase";
import { publicMediaUrl } from "../../src/lib/media";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { Sheet } from "../../src/components/ui/sheet";
import { confirmDialog } from "../../src/components/ui/dialog";
import { staffRows } from "../../src/features/admin/api";
import { Actions, AdminGate, AdminScreen, Card, Empty, Failed, Loading, Meta, Pill, Section, Segmented, type Tone } from "../../src/features/admin/ui";
import { Choice, Field, PhotoField, photoFields, useWebAction } from "../../src/features/admin/form";
import type { PickedPhoto } from "../../src/features/admin/web";

type Status = "draft" | "published" | "retired";
type Broadcaster = { id: string; name: string; role: string; photo_key: string | null; photo_alt: string | null; highlights: string | null; sort_order: number; status: Status; revision: number };
type Draft = { id: string | null; revision: number | null; name: string; role: string; highlights: string; sortOrder: string; status: Status; photoKey: string | null; photoAlt: string };

const KEY = ["admin", "broadcasters"] as const;
const STATUS: Record<Status, { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "neutral" },
  published: { label: "On the website", tone: "success" },
  retired: { label: "Retired", tone: "warning" },
};
const STATUS_OPTIONS = [{ value: "draft", label: "Draft" }, { value: "published", label: "Publish" }, { value: "retired", label: "Retired" }] as const;
const EMPTY: Draft = { id: null, revision: null, name: "", role: "", highlights: "", sortOrder: "100", status: "draft", photoKey: null, photoAlt: "" };

export default function AdminBroadcasters() {
  return (
    <AdminGate capability="radio.manage">
      <Roster />
    </AdminGate>
  );
}

function Roster() {
  const [filter, setFilter] = useState<"all" | Status>("all");
  const [editing, setEditing] = useState<Draft | null>(null);
  const roster = useQuery({
    queryKey: KEY,
    queryFn: () => staffRows<Broadcaster>(supabase().from("broadcasters").select("id,name,role,photo_key,photo_alt,highlights,sort_order,status,revision").order("sort_order").order("name").limit(200) as never),
  });
  const rows = roster.data ?? [];
  const shown = filter === "all" ? rows : rows.filter((row) => row.status === filter);
  const count = (status: Status) => rows.filter((row) => row.status === status).length || undefined;
  return (
    <AdminScreen
      title="Broadcasters"
      subtitle="DJs and presenters on the public roster"
      onRefresh={() => roster.refetch()}
      right={<Button label="Add" size="sm" icon="add" onPress={() => setEditing({ ...EMPTY })} />}
    >
      {roster.isLoading ? <Loading /> : roster.error ? <Failed error={roster.error} onRetry={() => void roster.refetch()} /> : (
        <>
          <Segmented
            swipe
            value={filter}
            onChange={setFilter}
            options={[{ value: "all", label: "All", count: rows.length || undefined }, { value: "published", label: "Live", count: count("published") }, { value: "draft", label: "Drafts", count: count("draft") }, { value: "retired", label: "Retired", count: count("retired") }]}
          />
          <Section title={filter === "all" ? "Roster" : STATUS[filter].label} count={shown.length} note="Lower order numbers appear first on the public page.">
            {shown.length ? shown.map((row) => <BroadcasterCard key={row.id} row={row} onEdit={() => setEditing(draftFrom(row))} />) : (
              <Empty icon="mic-outline" title={rows.length ? "Nobody here" : "No broadcasters yet"} note={rows.length ? undefined : "Tap Add to put your first presenter on the roster."} />
            )}
          </Section>
        </>
      )}
      <Editor draft={editing} onClose={() => setEditing(null)} />
    </AdminScreen>
  );
}

function draftFrom(row: Broadcaster): Draft {
  return { id: row.id, revision: row.revision, name: row.name, role: row.role, highlights: row.highlights ?? "", sortOrder: String(row.sort_order), status: row.status, photoKey: row.photo_key, photoAlt: row.photo_alt ?? "" };
}

/** Every field the website's status form sends, so a status change never wipes the profile. */
function statusFields(row: Broadcaster, status: Status) {
  return { id: row.id, status, revision: row.revision, name: row.name, role: row.role, highlights: row.highlights ?? "", photo_key: row.photo_key ?? "", photo_alt: row.photo_alt ?? "", sort_order: row.sort_order };
}

function BroadcasterCard({ row, onEdit }: { row: Broadcaster; onEdit: () => void }) {
  const { run, busy } = useWebAction([KEY]);
  const photo = row.photo_key ? publicMediaUrl(row.photo_key) : null;
  const setStatus = async (status: Status) => {
    if (status === "retired" && !(await confirmDialog({ title: `Retire ${row.name}?`, message: "They leave the public roster. You can bring them back at any time.", confirmLabel: "Retire" }))) return;
    void run("broadcasters.status", statusFields(row, status), { tag: status, success: status === "published" ? `${row.name} is on the website.` : status === "retired" ? `${row.name} is retired.` : "Moved to drafts." });
  };
  return (
    <Card>
      <View style={styles.head}>
        {photo ? <Image source={{ uri: photo }} style={styles.photo} accessibilityLabel={row.photo_alt ?? row.name} /> : <View style={[styles.photo, styles.noPhoto]}><AppText variant="subtitle" tone="muted">{row.name.slice(0, 1).toUpperCase()}</AppText></View>}
        <View style={styles.flex}>
          <AppText variant="subtitle" numberOfLines={1}>{row.name}</AppText>
          <AppText variant="small" numberOfLines={1}>{row.role}</AppText>
          <View style={styles.pills}><Pill label={STATUS[row.status].label} tone={STATUS[row.status].tone} /><Meta>Order {row.sort_order}</Meta></View>
        </View>
      </View>
      {row.highlights ? <AppText variant="caption" numberOfLines={3}>{row.highlights}</AppText> : null}
      <Actions>
        <Button label="Edit" size="sm" variant="secondary" icon="create-outline" onPress={onEdit} disabled={Boolean(busy)} />
        {row.status !== "published" ? <Button label="Publish" size="sm" icon="globe-outline" loading={busy === "published"} disabled={Boolean(busy)} onPress={() => void setStatus("published")} /> : null}
        {row.status === "published" ? <Button label="Move to drafts" size="sm" variant="ghost" loading={busy === "draft"} disabled={Boolean(busy)} onPress={() => void setStatus("draft")} /> : null}
        {row.status !== "retired" ? <Button label="Retire" size="sm" variant="ghost" icon="archive-outline" loading={busy === "retired"} disabled={Boolean(busy)} onPress={() => void setStatus("retired")} /> : null}
      </Actions>
    </Card>
  );
}

function Editor({ draft, onClose }: { draft: Draft | null; onClose: () => void }) {
  return (
    <Sheet visible={Boolean(draft)} onClose={onClose} title={draft?.id ? "Edit broadcaster" : "Add a broadcaster"} subtitle="Shown on the public Broadcasters page once published.">
      <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
        {draft ? <EditorForm key={draft.id ?? "new"} initial={draft} onDone={onClose} /> : null}
      </ScrollView>
    </Sheet>
  );
}

function EditorForm({ initial, onDone }: { initial: Draft; onDone: () => void }) {
  const { run, busy } = useWebAction([KEY]);
  const [form, setForm] = useState(initial);
  const [photo, setPhoto] = useState<PickedPhoto | null>(null);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setForm((current) => ({ ...current, [key]: value }));
  const hasPhoto = Boolean(photo || form.photoKey);
  const nameOk = form.name.trim().length >= 2;
  const roleOk = form.role.trim().length >= 2;
  const altOk = !hasPhoto || form.photoAlt.trim().length >= 3;
  const save = async () => {
    const result = await run("broadcasters.save", async () => ({
      ...(form.id ? { id: form.id, revision: form.revision ?? 0 } : {}),
      name: form.name.trim(),
      role: form.role.trim(),
      highlights: form.highlights.trim(),
      sort_order: Number.isSafeInteger(Number(form.sortOrder)) ? Number(form.sortOrder) : 100,
      status: form.status,
      photo_key: form.photoKey ?? "",
      photo_alt: form.photoAlt.trim(),
      ...(await photoFields("photo_file", photo)),
    }), { tag: "save", success: form.status === "published" ? `${form.name.trim()} is on the website.` : "Saved." });
    if (result) onDone();
  };
  return (
    <View style={styles.form}>
      <Field label="Name" value={form.name} onChangeText={(value) => set("name", value)} maxLength={160} placeholder="DJ Ayo" error={form.name && !nameOk ? "At least 2 characters." : null} />
      <Field label="Role or show" value={form.role} onChangeText={(value) => set("role", value)} maxLength={160} placeholder="Morning show host" error={form.role && !roleOk ? "At least 2 characters." : null} />
      <Field label="Highlights (optional)" value={form.highlights} onChangeText={(value) => set("highlights", value)} multiline maxLength={2000} placeholder="Shows, achievements, what listeners love" />
      <PhotoField label="Photo (optional)" note="A clear head-and-shoulders photo works best." photo={photo} currentUrl={form.photoKey ? publicMediaUrl(form.photoKey) : null} onChange={setPhoto} />
      {form.photoKey && !photo ? <Button label="Remove current photo" size="sm" variant="ghost" icon="trash-outline" onPress={() => set("photoKey", null)} /> : null}
      {hasPhoto ? <Field label="Describe the photo" value={form.photoAlt} onChangeText={(value) => set("photoAlt", value)} maxLength={300} placeholder="DJ Ayo smiling at the studio desk" hint="Read aloud by screen readers. Needed to publish a photo." error={!altOk && form.photoAlt ? "At least 3 characters." : null} /> : null}
      <Field label="Order" value={form.sortOrder} onChangeText={(value) => set("sortOrder", value.replace(/[^\d]/g, "").slice(0, 5))} keyboardType="number-pad" hint="Lower numbers appear first." />
      <Choice label="Status" value={form.status} options={STATUS_OPTIONS} onChange={(value) => set("status", value)} />
      <Button label={form.id ? "Save changes" : "Add to the roster"} icon="save-outline" loading={busy === "save"} disabled={!nameOk || !roleOk || !altOk || Boolean(busy)} onPress={() => void save()} fullWidth />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  head: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  photo: { width: 56, height: 56, borderRadius: radius.pill, backgroundColor: colors.mist },
  noPhoto: { alignItems: "center", justifyContent: "center" },
  pills: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: 2 },
  form: { gap: spacing.md, paddingBottom: spacing.md },
  scroll: { maxHeight: 560 },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
