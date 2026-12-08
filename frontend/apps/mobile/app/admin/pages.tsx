/**
 * Admin mode → Site and legal pages. The About page (text and anchor/pioneer
 * photos) and the notes shown on Privacy, Terms and Community guidelines.
 */
import { useEffect, useState } from "react";
import { Image, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "../../src/lib/supabase";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { staffRows } from "../../src/features/admin/api";
import { AdminGate, AdminScreen, Card, DraftRestored, Failed, Loading, Meta, Section, Segmented, when } from "../../src/features/admin/ui";
import { useFormDraft } from "../../src/lib/form-drafts";
import { Field, PhotoField, photoFields, useWebAction, YesNo } from "../../src/features/admin/form";
import type { PickedPhoto } from "../../src/features/admin/web";

type Photo = { url?: string; alt?: string; credit?: string };
type PageRow = { page: string; body: string; photos: Photo[] | null; revision: number; updated_at: string };
type PageKey = "about" | "privacy" | "terms" | "guidelines";
const KEY = ["admin", "site-pages"] as const;
const PAGES: Array<{ value: PageKey; label: string; hint: string }> = [
  { value: "about", label: "About", hint: "Shown on the About page. Short paragraphs separated by a blank line." },
  { value: "privacy", label: "Privacy", hint: "A short note shown above the full privacy policy." },
  { value: "terms", label: "Terms", hint: "A short note shown above the full terms." },
  { value: "guidelines", label: "Guidelines", hint: "A short note shown above the community guidelines." },
];
const NEW_SLOTS = 3;

export default function AdminPages() {
  return (
    <AdminGate capability="site.content">
      <Pages />
    </AdminGate>
  );
}

function Pages() {
  const [page, setPage] = useState<PageKey>("about");
  // Unsaved text or photos on the open page: swiping to another page asks first.
  const [dirty, setDirty] = useState(false);
  const data = useQuery({
    queryKey: KEY,
    queryFn: () => staffRows<PageRow>(supabase().from("site_pages").select("page,body,photos,revision,updated_at").limit(10) as never),
  });
  const row = data.data?.find((r) => r.page === page) ?? null;
  return (
    <AdminScreen title="Site & legal pages" subtitle="About, privacy, terms and guidelines" onRefresh={() => data.refetch()}>
      <Segmented swipe dirty={dirty} value={page} onChange={(next) => { setDirty(false); setPage(next); }} options={PAGES.map(({ value, label }) => ({ value, label }))} />
      {data.isLoading ? <Loading /> : data.error ? <Failed error={data.error} onRetry={() => void data.refetch()} /> : (
        <PageEditor key={`${page}:${row?.revision ?? 0}`} page={page} row={row} onDirty={setDirty} />
      )}
    </AdminScreen>
  );
}

function PageEditor({ page, row, onDirty }: { page: PageKey; row: PageRow | null; onDirty: (dirty: boolean) => void }) {
  const info = PAGES.find((p) => p.value === page)!;
  const [body, setBody] = useState(row?.body ?? "");
  const existing = Array.isArray(row?.photos) ? row!.photos : [];
  const [keep, setKeep] = useState<boolean[]>(existing.map(() => true));
  const [uploads, setUploads] = useState<Array<{ photo: PickedPhoto | null; alt: string; credit: string }>>(Array.from({ length: NEW_SLOTS }, () => ({ photo: null, alt: "", credit: "" })));
  useEffect(() => { setKeep(existing.map(() => true)); }, [existing.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const { run, busy } = useWebAction([KEY]);
  // Unsaved page text survives leaving the app (photos are picked again).
  const draft = useFormDraft(`admin-page:${page}`, { body }, (saved) => setBody(saved.body ?? ""));
  const dirty = body !== (row?.body ?? "") || uploads.some((u) => u.photo) || keep.some((k) => !k);
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
  const missingAlt = uploads.some((u) => u.photo && u.alt.trim().length < 3);

  const save = async () => {
    if (page !== "about") {
      if (await run("pages.legal-save", { page, body, revision: String(row?.revision ?? 0) }, { tag: "save", success: "Page saved" })) draft.clear();
      return;
    }
    const saved = await run("pages.site-save", async () => {
      const fields: Record<string, string | boolean> = { page, body, revision: String(row?.revision ?? 0) };
      existing.forEach((photo, index) => {
        const slot = index + 1;
        if (!keep[index] || !photo.url) return;
        Object.assign(fields, { [`photoKeep${slot}`]: true, [`photoUrl${slot}`]: photo.url, [`photoAltKeep${slot}`]: photo.alt ?? "", [`photoCreditKeep${slot}`]: photo.credit ?? "" });
      });
      for (let i = 0; i < uploads.length; i += 1) {
        const upload = uploads[i];
        if (!upload.photo) continue;
        Object.assign(fields, await photoFields(`photoFile${i + 1}`, upload.photo), { [`photoAlt${i + 1}`]: upload.alt.trim(), [`photoCredit${i + 1}`]: upload.credit.trim() });
      }
      return fields;
    }, { tag: "save", success: "Page saved" });
    if (saved) draft.clear();
  };

  return (
    <>
      <Section title={info.label} note={row ? `Last saved ${when(row.updated_at)}` : "Not written yet"}>
        <Card>
          {draft.restored ? <DraftRestored onDiscard={draft.discard} /> : null}
          <Field label="Text" hint={info.hint} value={body} onChangeText={setBody} multiline maxLength={50000} style={{ minHeight: 200 }} />
        </Card>
      </Section>
      {page === "about" ? (
        <Section title="Anchor and pioneer photos" note="Untick a photo to take it off the page. Up to 12 in total.">
          <Card>
            {existing.map((photo, index) => (
              <View key={`${photo.url}-${index}`} style={{ gap: 6 }}>
                {photo.url ? <Image source={{ uri: photo.url }} style={{ width: "100%", aspectRatio: 16 / 9, borderRadius: 12 }} accessibilityLabel={photo.alt ?? "Photo"} /> : null}
                <YesNo label={photo.alt || "Photo"} note={photo.credit || undefined} value={keep[index] ?? true} onChange={(on) => setKeep((k) => k.map((v, i) => (i === index ? on : v)))} />
              </View>
            ))}
            {!existing.length ? <Meta>No photos yet.</Meta> : null}
          </Card>
          {uploads.map((upload, index) => (
            <Card key={index}>
              <PhotoField label={`New photo ${index + 1}`} photo={upload.photo} onChange={(photo) => setUploads((u) => u.map((v, i) => (i === index ? { ...v, photo } : v)))} />
              {upload.photo ? (
                <>
                  <Field label="What it shows" value={upload.alt} onChangeText={(alt) => setUploads((u) => u.map((v, i) => (i === index ? { ...v, alt } : v)))} maxLength={500} />
                  <Field label="Credit" value={upload.credit} onChangeText={(credit) => setUploads((u) => u.map((v, i) => (i === index ? { ...v, credit } : v)))} maxLength={300} />
                </>
              ) : null}
            </Card>
          ))}
        </Section>
      ) : null}
      {missingAlt ? <AppText variant="small" tone="muted">Describe each new photo (3+ characters).</AppText> : null}
      <Button label="Save page" icon="save-outline" fullWidth loading={busy === "save"} disabled={missingAlt || Boolean(busy)} onPress={() => void save()} />
    </>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
