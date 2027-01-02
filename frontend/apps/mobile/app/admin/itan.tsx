import { ItanAdminDocument, saveItanPdf, type ItanPdfSelection } from "../../src/features/itan/admin-document";
import { fetchItanDocument } from "../../src/features/itan/documents";
/**
 * Admin mode → Itan Ilu Mi. Publishing is admin-only (capability
 * history.review): write and edit stories with a cover, pictures and an audio
 * reading; save drafts, publish now or schedule (Lagos time); feature or pin;
 * see read and listen counts; manage the towns and categories. Every save is
 * written to the audit log by the database.
 */
import { useMemo, useState } from "react";
import { StyleSheet } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { confirmDialog, showToast } from "../../src/components/ui/dialog";
import { colors, radius } from "../../src/theme";
import { supabase } from "../../src/lib/supabase";
import { haptic } from "../../src/lib/haptics";
import { adminErrorText, staffRows, staffRpc } from "../../src/features/admin/api";
import { Actions, AdminGate, AdminScreen, Card, DraftRestored, Empty, Failed, Loading, Meta, Pill, Section, Segmented, ToggleRow, type Tone, when } from "../../src/features/admin/ui";
import { useFormDraft } from "../../src/lib/form-drafts";
import { Choice, Field, RowLink } from "../../src/features/admin/form";
import { storeStaffImage } from "../../src/features/listings/api";
import { itanMediaUrl, type ItanPlace, type ItanStory } from "../../src/features/itan/api";

type Status = ItanStory["status"];
const STATUS_LABEL: Record<Status, string> = { draft: "Draft", scheduled: "Scheduled", published: "Published", archived: "Archived" };
const STATUS_TONE: Record<Status, Tone> = { draft: "neutral", scheduled: "info", published: "success", archived: "warning" };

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
  title: string; town_id: string; category_id: string; cover_key: string;
  is_featured: boolean; is_pinned: boolean; status: Status; publish_at: string;
};

function toDraft(story: ItanStory | null): Draft {
  return {
    title: story?.title ?? "", town_id: story?.town_id ?? "", category_id: story?.category_id ?? "",
    cover_key: story?.cover_key ?? "", is_featured: story?.is_featured ?? false, is_pinned: story?.is_pinned ?? false,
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
  const [pdf, setPdf] = useState<ItanPdfSelection | null>(null);
  const [savedStoryId, setSavedStoryId] = useState(story?.id ?? "");
  const activeStoryId = story?.id ?? savedStoryId;
  const documentQuery = useQuery({ queryKey: ["itan", "admin-document", activeStoryId || null], queryFn: () => fetchItanDocument(activeStoryId), enabled: Boolean(activeStoryId) });
  const currentDocument = documentQuery.data ?? null;
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  // Unsaved text survives leaving the app; it is back when this story is opened again.
  const local = useFormDraft(`admin-itan:${story?.id ?? "new"}`, draft, (saved) => setDraft((d) => ({ ...d, ...saved })));
  const done = () => { local.clear(); onDone(); };

  const uploadCover = async () => {
    const asset = await pickImage();
    if (!asset) return;
    setBusy("cover");
    try {
      const key = await storeStaffImage({ uri: asset.uri, width: asset.width, height: asset.height }, "itan", draft.title || "itan");
      set("cover_key", key);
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
    if ((status === "published" || status === "scheduled") && !pdf && !currentDocument) return setError("Choose a PDF before publishing or scheduling.");
    let publishAt: string | null = null;
    if (status === "scheduled") {
      publishAt = watInputToIso(draft.publish_at);
      if (!publishAt) return setError("Write the go-live time as YYYY-MM-DD HH:MM (Lagos time).");
      if (Date.parse(publishAt) < Date.now() + 60_000) return setError("Pick a go-live time in the future, or press Publish now.");
    }
    setBusy(status);
    let savedNow = false;
    let pdfSaved = false;
    const saveStory = (id: string, nextStatus: Status, nextPublishAt: string | null) => staffRpc<string>("staff_itan_save", {
      p_kind: "story",
      p_row: {
        id, title: draft.title.trim(), town_id: draft.town_id, category_id: draft.category_id,
        cover_key: draft.cover_key, is_featured: draft.is_featured, is_pinned: draft.is_pinned,
        status: nextStatus, publish_at: nextPublishAt ?? "",
      },
    });
    try {
      let storyId = activeStoryId;
      if (pdf && story) {
        const current = await fetchItanDocument(story.id);
        await saveItanPdf({ storyId: story.id, expected: current?.id ?? null, title: draft.title.trim(), selection: pdf });
        pdfSaved = true;
      }
      const initialStatus = !story && pdf ? "draft" : status;
      const initialPublishAt = initialStatus === "scheduled" ? publishAt : null;
      storyId = await saveStory(storyId, initialStatus, initialPublishAt);
      if (!storyId) throw new Error("The story could not be confirmed saved. Refresh before retrying.");
      savedNow = true;
      setSavedStoryId(storyId);
      if (pdf && !story) {
        const current = await fetchItanDocument(storyId);
        await saveItanPdf({ storyId, expected: current?.id ?? null, title: draft.title.trim(), selection: pdf });
        pdfSaved = true;
      }
      if (!story && pdf && status !== "draft") {
        storyId = await saveStory(storyId, status, publishAt);
        if (!storyId) throw new Error("The story status could not be confirmed saved. Refresh before retrying.");
      }
      showToast(status === "published" ? "Published" : status === "scheduled" ? "Scheduled" : status === "archived" ? "Archived" : "Draft saved", { icon: "checkmark-circle" });
      done();
    } catch (e) {
      setError(pdfSaved
        ? `PDF attached, but the story status could not be confirmed. Refresh before retrying. ${adminErrorText(e)}`
        : savedNow
          ? `Story saved as a draft, but the PDF could not be attached. Try again. ${adminErrorText(e)}`
          : adminErrorText(e));
    } finally {
      setBusy(null);
    }
  };

  const removePdf = async () => {
    if (!activeStoryId || !currentDocument) return;
    if (!await confirmDialog({ title: "Remove PDF attachment?", message: "New reader access stops. Copies already downloaded cannot be recalled.", confirmLabel: "Remove attachment", destructive: true, icon: "document-outline" })) return;
    setBusy("pdf");
    setError(null);
    try {
      await saveItanPdf({ storyId: activeStoryId, expected: currentDocument.id, title: draft.title.trim(), selection: null, remove: true });
      setPdf(null);
      await documentQuery.refetch();
      showToast("PDF attachment removed", { icon: "checkmark-circle" });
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
      <Section title="Story">
        <Field label="Title" value={draft.title} onChangeText={(v) => set("title", v)} maxLength={160} />
        <Choice label="Town" value={draft.town_id} onChange={(v) => set("town_id", v)} options={[{ value: "", label: "None" }, ...towns.filter((t) => t.is_active || t.id === draft.town_id).map((t) => ({ value: t.id, label: t.name }))]} />
        <Choice label="Category" value={draft.category_id} onChange={(v) => set("category_id", v)} options={[{ value: "", label: "None" }, ...categories.filter((c) => c.is_active || c.id === draft.category_id).map((c) => ({ value: c.id, label: c.name }))]} />
      </Section>

      <Section title="Cover photo">
        {cover ? <Image source={{ uri: cover }} style={styles.cover} contentFit="cover" /> : <AppText variant="small" tone="muted">No cover yet — cards show a plain banner.</AppText>}
        <Actions>
          <Button label={cover ? "Replace cover" : "Add cover from device"} icon="image-outline" size="sm" variant="secondary" loading={busy === "cover"} onPress={() => void uploadCover()} />
          {cover ? <Button label="Remove" size="sm" variant="ghost" onPress={() => set("cover_key", "")} /> : null}
        </Actions>
      </Section>

      <Section title="PDF document">
        <Card>
          <ItanAdminDocument
            current={currentDocument}
            selected={pdf}
            onSelect={setPdf}
            onRemove={() => void removePdf()}
            busy={Boolean(busy)}
            message={documentQuery.isError ? "Attachment information is unavailable. Refresh before replacing it." : undefined}
          />
        </Card>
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
  cover: { width: "100%", aspectRatio: 16 / 10, borderRadius: radius.md, backgroundColor: colors.mist },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
