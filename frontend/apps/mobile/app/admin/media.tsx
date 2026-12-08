/**
 * Admin mode → Media library. The public photo gallery: add a photo by its
 * public address (with credit, description and rights), or remove one.
 */
import { useState } from "react";
import { Image, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "../../src/lib/supabase";
import { publicMediaUrl } from "../../src/lib/media";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { confirmDialog } from "../../src/components/ui/dialog";
import { staffRows } from "../../src/features/admin/api";
import { AdminGate, AdminScreen, Card, DraftRestored, Empty, Failed, Loading, Meta, Section, when } from "../../src/features/admin/ui";
import { useFormDraft } from "../../src/lib/form-drafts";
import { Field, useWebAction } from "../../src/features/admin/form";

type Photo = { id: string; title: string; credit: string | null; alt_text: string | null; provider: string; object_key: string; created_at: string };
const KEY = ["admin", "media"] as const;
const urlOf = (photo: Photo) => (photo.provider === "external" ? photo.object_key : publicMediaUrl(photo.object_key));

export default function AdminMedia() {
  return (
    <AdminGate capability="site.content">
      <Media />
    </AdminGate>
  );
}

function Media() {
  const photos = useQuery({
    queryKey: KEY,
    queryFn: () => staffRows<Photo>(supabase().from("media_assets").select("id,title,credit,alt_text,provider,object_key,created_at").eq("kind", "gallery").order("created_at", { ascending: false }).limit(200) as never),
  });
  const [form, setForm] = useState({ title: "", credit: "", alt_text: "", media_url: "", rights_note: "" });
  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));
  // Unsaved text survives leaving the app (cleared once the photo is added).
  const draft = useFormDraft("admin-media:new", form, (saved) => setForm((f) => ({ ...f, ...saved })));
  const { run, busy } = useWebAction([KEY]);
  const problem = form.title.trim().length < 2 ? "Give the photo a title." : form.alt_text.trim().length < 5 ? "Describe the photo (5+ characters)." : !/^https:\/\/\S+$/.test(form.media_url.trim()) ? "Paste the photo's public https address." : form.rights_note.trim().length < 5 ? "Say why we may publish it (5+ characters)." : null;
  return (
    <AdminScreen title="Media library" subtitle="Photos in the public gallery" onRefresh={() => photos.refetch()}>
      <Section title="Add a photo">
        <Card>
          {draft.restored ? <DraftRestored onDiscard={draft.discard} /> : null}
          <Field label="Title" value={form.title} onChangeText={set("title")} maxLength={160} />
          <Field label="Photo address (https)" value={form.media_url} onChangeText={set("media_url")} autoCapitalize="none" keyboardType="url" maxLength={2048} />
          <Field label="Describe the photo" value={form.alt_text} onChangeText={set("alt_text")} maxLength={300} />
          <Field label="Credit" value={form.credit} onChangeText={set("credit")} maxLength={300} />
          <Field label="Rights" hint="Who owns it and why we may publish it." value={form.rights_note} onChangeText={set("rights_note")} multiline maxLength={2000} />
          {problem ? <Meta>{problem}</Meta> : null}
          <Button label="Add to gallery" size="sm" icon="add" loading={busy === "add"} disabled={Boolean(problem) || Boolean(busy)} onPress={() => void run("media.add", Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim()])), { tag: "add", success: "Added to the gallery" }).then((r) => { if (r) { draft.clear(); setForm({ title: "", credit: "", alt_text: "", media_url: "", rights_note: "" }); } })} />
        </Card>
      </Section>
      {photos.isLoading ? <Loading /> : photos.error ? <Failed error={photos.error} onRetry={() => void photos.refetch()} /> : (
        <Section title="Gallery" count={photos.data?.length ?? 0}>
          {!photos.data?.length ? <Empty icon="images-outline" title="No photos yet" /> : null}
          {photos.data?.map((photo) => {
            const uri = urlOf(photo);
            return (
              <Card key={photo.id}>
                {uri ? <Image source={{ uri }} style={{ width: "100%", aspectRatio: 16 / 9, borderRadius: 12 }} accessibilityLabel={photo.alt_text ?? photo.title} /> : null}
                <View>
                  <AppText variant="subtitle">{photo.title}</AppText>
                  <Meta>{photo.credit ? `${photo.credit} · ` : ""}{when(photo.created_at)}</Meta>
                </View>
                <Button label="Remove" size="sm" variant="ghost" icon="trash-outline" loading={busy === photo.id} disabled={Boolean(busy)} onPress={() => void confirmDialog({ title: "Remove this photo from the gallery?", confirmLabel: "Remove", destructive: true }).then((ok) => { if (ok) void run("media.remove", { asset_id: photo.id }, { tag: photo.id, success: "Removed" }); })} />
              </Card>
            );
          })}
        </Section>
      )}
    </AdminScreen>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
