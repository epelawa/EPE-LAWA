import { ItanAdminDocument } from "../../src/features/itan/admin-document";
/**
 * Admin mode → Itan Ilu Mi. Publishing is admin-only (capability
 * history.review): write and edit stories with a cover, pictures and an audio
 * reading; save drafts, publish now or schedule (Lagos time); feature or pin;
 * see read and listen counts; manage the towns and categories. Every save is
 * written to the audit log by the database.
 */
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { Ionicons } from "@expo/vector-icons";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { confirmDialog, showToast } from "../../src/components/ui/dialog";
import { colors, radius, spacing } from "../../src/theme";
import { supabase } from "../../src/lib/supabase";
import { haptic } from "../../src/lib/haptics";
import { adminErrorText, staffRows, staffRpc } from "../../src/features/admin/api";
import { Actions, AdminGate, AdminScreen, Card, DraftRestored, Empty, Failed, Loading, Meta, Pill, Section, Segmented, ToggleRow, type Tone, when } from "../../src/features/admin/ui";
import { useFormDraft } from "../../src/lib/form-drafts";
import { Choice, Field, RowLink } from "../../src/features/admin/form";
import { storeStaffImage } from "../../src/features/listings/api";
import { itanMediaUrl, type ItanImage, type ItanPlace, type ItanStory } from "../../src/features/itan/api";

type Status = ItanStory["status"];
const STATUS_LABEL: Record<Status, string> = { draft: "Draft", scheduled: "Scheduled", published: "Published", archived: "Archived" };
const STATUS_TONE: Record<Status, Tone> = { draft: "neutral", scheduled: "info", published: "success", archived: "warning" };
const MAX_IMAGES = 10;

/** "2027-01-20 09:00" (Lagos) ⇄ ISO. Lagos has no daylight saving: always UTC+1. */
function watInputToIso(text: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const date = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00+01:00`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
function isoToWatInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  return new Date(t + 3_600_000).toISOString().slice(0, 16).replace("T", " ");
}

export default function AdminItan() {
  return (
    <AdminGate capability="history.review">
      <ItanAdmin />
    </AdminGate>
  );
}

async function fetchAll(): Promise<{ stories: ItanStory[]; towns: ItanPlace[]; categories: ItanPlace[] }> {
  const db = supabase();
  const [stories, towns, categories] = await Promise.all([
    staffRows<ItanStory>(db.from("itan_stories").select("*,town:itan_towns(name),category:itan_categories(name)").order("is_pinned", { ascending: false }).order("updated_at", { ascending: false }).limit(300) as never),
    staffRows<ItanPlace>(db.from("itan_towns").select("id,name,sort_order,is_active").order("sort_order").limit(200) as never),
    staffRows<ItanPlace>(db.from("itan_categories").select("id,name,sort_order,is_active").order("sort_order").limit(200) as never),
  ]);
  return { stories, towns, categories };
}

function ItanAdmin() {
  const client = useQueryClient();
  const data = useQuery({ queryKey: ["admin", "itan"], queryFn: fetchAll });
  const [tab, setTab] = useState<"stories" | "places">("stories");
  const [filter, setFilter] = useState<Status | "all">("all");
  const [editing, setEditing] = useState<ItanStory | "new" | null>(null);
  const refresh = async () => {
    await data.refetch();
    void client.invalidateQueries({ queryKey: ["itan"] });
  };
  const stories = useMemo(() => (data.data?.stories ?? []).filter((s) => filter === "all" || s.status === filter), [data.data, filter]);
  const totals = useMemo(() => (data.data?.stories ?? []).reduce((acc, s) => ({ reads: acc.reads + (s.read_count ?? 0), listens: acc.listens + (s.listen_count ?? 0) }), { reads: 0, listens: 0 }), [data.data]);

  if (editing) {
    return (
      <AdminScreen title={editing === "new" ? "New story" : "Edit story"} subtitle="Itan Ilu Mi">
        <StoryEditor
          story={editing === "new" ? null : editing}
          towns={data.data?.towns ?? []}
          categories={data.data?.categories ?? []}
          onDone={() => { setEditing(null); void refresh(); }}
        />
      </AdminScreen>
    );
  }

  return (
    <AdminScreen title="Itan Ilu Mi" subtitle="The stories of our towns — published by the team only" onRefresh={refresh}>
      <Segmented swipe value={tab} onChange={setTab} options={[{ value: "stories", label: "Stories", count: data.data?.stories.length }, { value: "places", label: "Towns & categories" }]} />
      {data.isLoading ? <Loading /> : data.error ? <Failed error={data.error} onRetry={() => void data.refetch()} /> : tab === "stories" ? (
        <>
          <Card>
            <Meta>{`${totals.reads.toLocaleString("en-NG")} reads · ${totals.listens.toLocaleString("en-NG")} listens across ${data.data?.stories.length ?? 0} stories`}</Meta>
            <Actions><Button label="Write a story" icon="add" size="sm" onPress={() => setEditing("new")} /></Actions>
          </Card>
          <Choice label="Show" value={filter} onChange={setFilter} options={[{ value: "all", label: "All" }, { value: "published", label: "Published" }, { value: "scheduled", label: "Scheduled" }, { value: "draft", label: "Drafts" }, { value: "archived", label: "Archived" }]} />
          {stories.length ? stories.map((story) => (
            <RowLink
              key={story.id}
              title={`${story.is_pinned ? "Pinned · " : story.is_featured ? "Featured · " : ""}${story.title}`}
              note={[story.town?.name, story.status === "scheduled" ? `goes live ${isoToWatInput(story.publish_at)} WAT` : story.published_at ? when(story.published_at) : `edited ${when(story.updated_at)}`, `${story.read_count} reads`, story.audio_url ? `${story.listen_count} listens` : null].filter(Boolean).join(" · ")}
              right={<Pill label={STATUS_LABEL[story.status]} tone={STATUS_TONE[story.status]} />}
              onPress={() => setEditing(story)}
            />
          )) : <Empty icon="book-outline" title="No stories here" note="Write the first story of a town — save it as a draft until it is ready." />}
        </>
      ) : (
        <>
          <Places kind="town" title="Towns" rows={data.data?.towns ?? []} onSaved={refresh} />
          <Places kind="category" title="Categories" rows={data.data?.categories ?? []} onSaved={refresh} />
        </>
      )}
    </AdminScreen>
  );
}

function Places({ kind, title, rows, onSaved }: { kind: "town" | "category"; title: string; rows: ItanPlace[]; onSaved: () => Promise<void> }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async (row: Record<string, unknown>, done?: string) => {
    setBusy(true);
    try {
      await staffRpc("staff_itan_save", { p_kind: kind, p_row: row });
      if (done) showToast(done, { icon: "checkmark-circle" });
      await onSaved();
    } catch (e) {
      showToast(adminErrorText(e), { icon: "alert-circle" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title={title} count={rows.length}>
      {rows.map((row) => (
        <ToggleRow key={row.id} label={row.name} note={row.is_active ? "Shown to readers" : "Hidden"} value={row.is_active} disabled={busy} onChange={(on) => void save({ id: row.id, is_active: on })} />
      ))}
      <Field label={`Add a ${kind}`} value={name} onChangeText={setName} maxLength={60} placeholder={kind === "town" ? "e.g. Ejinrin" : "e.g. Kings and chiefs"} />
      <Actions>
        <Button label="Add" size="sm" icon="add" loading={busy} disabled={name.trim().length < 2} onPress={() => void save({ name: name.trim(), sort_order: (rows.length + 1) * 10 }, `${name.trim()} added`).then(() => setName(""))} />
      </Actions>
    </Section>
  );
}

type Draft = {
  title: string; summary: string; body: string; town_id: string; category_id: string; credit: string;
  cover_key: string; cover_alt: string; images: ItanImage[]; audio_url: string; audio_seconds: string;
  is_featured: boolean; is_pinned: boolean; status: Status; publish_at: string;
};

function toDraft(story: ItanStory | null): Draft {
  return {
    title: story?.title ?? "", summary: story?.summary ?? "", body: story?.body ?? "",
    town_id: story?.town_id ?? "", category_id: story?.category_id ?? "", credit: story?.credit ?? "",
    cover_key: story?.cover_key ?? "", cover_alt: story?.cover_alt ?? "", images: Array.isArray(story?.images) ? story.images : [],
    audio_url: story?.audio_url ?? "", audio_seconds: story?.audio_seconds ? String(story.audio_seconds) : "",
    is_featured: story?.is_featured ?? false, is_pinned: story?.is_pinned ?? false,
    status: story?.status ?? "draft", publish_at: isoToWatInput(story?.publish_at),
  };
}

async function pickImage(): Promise<ImagePicker.ImagePickerAsset | null> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    showToast("Allow photo access in Settings to add pictures.", { icon: "images-outline" });
    return null;
  }
  const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1, allowsMultipleSelection: false });
  return picked.canceled ? null : picked.assets[0] ?? null;
}

function StoryEditor({ story, towns, categories, onDone }: { story: ItanStory | null; towns: ItanPlace[]; categories: ItanPlace[]; onDone: () => void }) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(story));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  // Unsaved text survives leaving the app; it is back when this story is opened again.
  const local = useFormDraft(`admin-itan:${story?.id ?? "new"}`, draft, (saved) => setDraft((d) => ({ ...d, ...saved })));
  const done = () => { local.clear(); onDone(); };

  const upload = async (target: "cover" | "image") => {
    const asset = await pickImage();
    if (!asset) return;
    setBusy(target);
    try {
      const key = await storeStaffImage({ uri: asset.uri, width: asset.width, height: asset.height }, "itan", draft.title || "itan");
      if (target === "cover") set("cover_key", key);
      else setDraft((d) => ({ ...d, images: [...d.images, { key, caption: null }].slice(0, MAX_IMAGES) }));
      haptic.success();
    } catch (e) {
      showToast(adminErrorText(e), { icon: "alert-circle" });
    } finally {
      setBusy(null);
    }
  };

  const save = async (status: Status) => {
    setError(null);
    if (draft.title.trim().length < 3) return setError("Give the story a title (at least 3 characters).");
    if (status !== "draft" && draft.body.trim().length < 40) return setError("Write the story text before publishing (at least 40 characters).");
    const audio = draft.audio_url.trim();
    if (audio && !/^https:\/\/\S+$/i.test(audio) && !/^media\/[a-z0-9/._-]+$/i.test(audio)) return setError("The audio link must start with https://");
    let publishAt: string | null = null;
    if (status === "scheduled") {
      publishAt = watInputToIso(draft.publish_at);
      if (!publishAt) return setError("Write the go-live time as YYYY-MM-DD HH:MM (Lagos time).");
      if (Date.parse(publishAt) < Date.now() + 60_000) return setError("Pick a go-live time in the future, or press Publish now.");
    }
    setBusy(status);
    try {
      await staffRpc("staff_itan_save", {
        p_kind: "story",
        p_row: {
          id: story?.id ?? "", title: draft.title.trim(), summary: draft.summary.trim(), body: draft.body.trim(),
          town_id: draft.town_id, category_id: draft.category_id, credit: draft.credit.trim(),
          cover_key: draft.cover_key, cover_alt: draft.cover_alt.trim(), images: draft.images,
          audio_url: audio, audio_seconds: /^\d{1,5}$/.test(draft.audio_seconds.trim()) ? draft.audio_seconds.trim() : "",
          is_featured: draft.is_featured, is_pinned: draft.is_pinned, status, publish_at: publishAt ?? "",
        },
      });
      showToast(status === "published" ? "Published" : status === "scheduled" ? "Scheduled" : status === "archived" ? "Archived" : "Draft saved", { icon: "checkmark-circle" });
      done();
    } catch (e) {
      setError(adminErrorText(e));
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!story) return;
    const ok = await confirmDialog({ title: "Delete this story?", message: `"${story.title}" will be removed for everyone. This cannot be undone.`, confirmLabel: "Delete", destructive: true });
    if (!ok) return;
    setBusy("delete");
    try {
      await staffRpc("staff_itan_save", { p_kind: "story", p_row: { id: story.id, delete: "true" } });
      showToast("Story deleted", { icon: "trash-outline" });
      done();
    } catch (e) {
      setError(adminErrorText(e));
    } finally {
      setBusy(null);
    }
  };

  const cover = itanMediaUrl(draft.cover_key);
  return (
    <>
      {local.restored ? <DraftRestored onDiscard={local.discard} /> : null}
      {story ? <Card><Meta>{`${STATUS_LABEL[story.status]} · ${story.read_count} reads · ${story.listen_count} listens · edited ${when(story.updated_at)}`}</Meta></Card> : null}
      {story ? <Section title="Document"><Card><ItanAdminDocument storyId={story.id} title={story.title} credit={story.credit ?? ""} /></Card></Section> : <Meta>Save the story as a draft first to attach an original PDF.</Meta>}
      <Section title="Story">
        <Field label="Title" value={draft.title} onChangeText={(v) => set("title", v)} maxLength={160} />
        <Field label="Summary" hint="One or two lines shown on the card and when shared." value={draft.summary} onChangeText={(v) => set("summary", v)} maxLength={300} multiline />
        <Field label="Story text" hint="Leave an empty line between paragraphs." value={draft.body} onChangeText={(v) => set("body", v)} multiline maxLength={40_000} style={styles.body} />
        <Field label="Credit" hint="Who told or researched the story (optional)." value={draft.credit} onChangeText={(v) => set("credit", v)} maxLength={120} />
        <Choice label="Town" value={draft.town_id} onChange={(v) => set("town_id", v)} options={[{ value: "", label: "None" }, ...towns.filter((t) => t.is_active || t.id === draft.town_id).map((t) => ({ value: t.id, label: t.name }))]} />
        <Choice label="Category" value={draft.category_id} onChange={(v) => set("category_id", v)} options={[{ value: "", label: "None" }, ...categories.filter((c) => c.is_active || c.id === draft.category_id).map((c) => ({ value: c.id, label: c.name }))]} />
      </Section>

      <Section title="Cover picture">
        {cover ? <Image source={{ uri: cover }} style={styles.cover} contentFit="cover" /> : <AppText variant="small" tone="muted">No cover yet — cards show a plain banner.</AppText>}
        <Field label="Cover description" hint="Read aloud by screen readers." value={draft.cover_alt} onChangeText={(v) => set("cover_alt", v)} maxLength={200} />
        <Actions>
          <Button label={cover ? "Replace cover" : "Add cover"} icon="image-outline" size="sm" variant="secondary" loading={busy === "cover"} onPress={() => void upload("cover")} />
          {cover ? <Button label="Remove" size="sm" variant="ghost" onPress={() => set("cover_key", "")} /> : null}
        </Actions>
      </Section>

      <Section title="Pictures in the story" count={draft.images.length} note={`Up to ${MAX_IMAGES}. Shown as a gallery under the text.`}>
        {draft.images.map((image, index) => (
          <View key={`${image.key}-${index}`} style={styles.imageRow}>
            <Image source={{ uri: itanMediaUrl(image.key) ?? undefined }} style={styles.thumb} contentFit="cover" />
            <View style={styles.flex}>
              <Field label={`Caption ${index + 1}`} value={image.caption ?? ""} maxLength={200} onChangeText={(v) => setDraft((d) => ({ ...d, images: d.images.map((img, i) => (i === index ? { ...img, caption: v } : img)) }))} />
            </View>
            <View>
              <Pressable accessibilityRole="button" accessibilityLabel="Move up" disabled={index === 0} onPress={() => setDraft((d) => { const next = [...d.images]; [next[index - 1], next[index]] = [next[index]!, next[index - 1]!]; return { ...d, images: next }; })} style={styles.iconBtn}>
                <Ionicons name="chevron-up" size={18} color={index === 0 ? colors.silver : colors.ink} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Remove picture" onPress={() => setDraft((d) => ({ ...d, images: d.images.filter((_, i) => i !== index) }))} style={styles.iconBtn}>
                <Ionicons name="trash-outline" size={18} color={colors.danger} />
              </Pressable>
            </View>
          </View>
        ))}
        {draft.images.length < MAX_IMAGES ? <Actions><Button label="Add picture" icon="add" size="sm" variant="secondary" loading={busy === "image"} onPress={() => void upload("image")} /></Actions> : null}
      </Section>

      <Section title="Audio reading" note="A link to an MP3 or M4A recording of the story (https). Leave empty for text only.">
        <Field label="Audio link" value={draft.audio_url} onChangeText={(v) => set("audio_url", v)} autoCapitalize="none" keyboardType="url" maxLength={500} />
        <Field label="Length in seconds (optional)" value={draft.audio_seconds} onChangeText={(v) => set("audio_seconds", v.replace(/\D/g, ""))} keyboardType="number-pad" maxLength={5} />
      </Section>

      <Section title="Placement">
        <ToggleRow label="Featured" note="Shown in the large cards at the top and on Home." value={draft.is_featured} onChange={(v) => set("is_featured", v)} />
        <ToggleRow label="Pinned" note="Always first in the list." value={draft.is_pinned} onChange={(v) => set("is_pinned", v)} />
        <Field label="Schedule (Lagos time)" hint="YYYY-MM-DD HH:MM — used by Schedule." value={draft.publish_at} onChangeText={(v) => set("publish_at", v)} placeholder="2027-02-01 09:00" maxLength={16} />
      </Section>

      {error ? <AppText variant="small" tone="danger">{error}</AppText> : null}
      <Actions>
        <Button label="Publish now" icon="send" loading={busy === "published"} disabled={Boolean(busy)} onPress={() => void save("published")} />
        <Button label="Schedule" icon="time-outline" variant="secondary" loading={busy === "scheduled"} disabled={Boolean(busy)} onPress={() => void save("scheduled")} />
        <Button label="Save draft" variant="secondary" loading={busy === "draft"} disabled={Boolean(busy)} onPress={() => void save("draft")} />
      </Actions>
      <Actions>
        {story && story.status !== "archived" ? <Button label="Archive" size="sm" variant="ghost" loading={busy === "archived"} disabled={Boolean(busy)} onPress={() => void save("archived")} /> : null}
        {story ? <Button label="Delete" size="sm" variant="danger" icon="trash-outline" loading={busy === "delete"} disabled={Boolean(busy)} onPress={() => void remove()} /> : null}
        <Button label="Cancel" size="sm" variant="ghost" onPress={done} />
      </Actions>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { minHeight: 220, textAlignVertical: "top" },
  cover: { width: "100%", aspectRatio: 16 / 10, borderRadius: radius.md, backgroundColor: colors.mist },
  imageRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  thumb: { width: 64, height: 64, borderRadius: radius.sm, backgroundColor: colors.mist },
  iconBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
