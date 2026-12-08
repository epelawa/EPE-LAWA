/**
 * Admin mode → Story editor. Opens with ?id=<article> to edit, or empty for a new
 * story. Saving runs the website Newsroom's own save, which also publishes when
 * the role allows it, exactly like "Save & publish" on the website.
 *
 * Story text: plain paragraphs separated by a blank line. A story written on the
 * website with headings, bold, links or pictures keeps that formatting unless the
 * editor chooses to rewrite the text here (the app then warns first).
 *
 * Everything typed is kept on the phone until it is saved (useFormDraft), so
 * leaving the app to copy something never loses the story.
 */
import { useEffect, useMemo, useState } from "react";
import { File } from "expo-file-system";
import { View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "../../src/lib/supabase";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { confirmDialog, showToast } from "../../src/components/ui/dialog";
import { openInApp } from "../../src/lib/browser";
import { siteLink } from "../../src/lib/config";
import { staffRows } from "../../src/features/admin/api";
import { can, useAdminMode } from "../../src/features/admin/mode";
import { Actions, AdminGate, AdminScreen, Banner, Card, DraftRestored, Empty, Failed, Loading, Meta, Pill, Section } from "../../src/features/admin/ui";
import { useFormDraft } from "../../src/lib/form-drafts";
import { Choice, Field, PhotoField, photoFields, useWebAction } from "../../src/features/admin/form";
import { bodyToText } from "../../src/features/admin/story-body";
import type { PickedPhoto } from "../../src/features/admin/web";

type Version = {
  id: string; title: string; summary: string | null; body: unknown; state: string; author_id: string; category_id: string;
  seo_title: string | null; seo_description: string | null; cover_url: string | null; cover_alt: string | null; cover_credit: string | null;
  cover_source_url: string | null; cover_license_url: string | null; cover_caption: string | null;
};
type Article = {
  id: string; slug: string; revision: number; current_version_id: string | null; published_version_id: string | null;
  published_at: string | null; is_breaking: boolean; breaking_until: string | null; current_version: Version | null;
};
type Option = { id: string; label: string };

const KEY = ["admin", "newsroom"] as const;
const UUID = /^[0-9a-f-]{36}$/i;

export default function AdminStory() {
  return (
    <AdminGate>
      <Story />
    </AdminGate>
  );
}

function Story() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const articleId = typeof params.id === "string" && UUID.test(params.id) ? params.id : null;
  const capabilities = useAdminMode((s) => s.capabilities);
  const mayWrite = can(capabilities, "article.create");
  const mayPublish = can(capabilities, "article.publish");
  const mayUnpublish = can(capabilities, "article.unpublish");
  const mayTag = can(capabilities, "article.review") || mayWrite;

  const article = useQuery({
    queryKey: [...KEY, "story", articleId],
    enabled: Boolean(articleId),
    queryFn: async () => {
      const rows = await staffRows<Article>(supabase().from("articles").select("id,slug,revision,current_version_id,published_version_id,published_at,is_breaking,breaking_until,current_version:article_versions!current_version_id(id,title,summary,body,state,author_id,category_id,seo_title,seo_description,cover_url,cover_alt,cover_credit,cover_source_url,cover_license_url,cover_caption)").eq("id", articleId).limit(1) as never);
      const found = rows[0] ?? null;
      let tags: string[] = [];
      if (found?.current_version_id) {
        const tagRows = await staffRows<{ tags: { label?: string } | Array<{ label?: string }> | null }>(supabase().from("article_version_tags").select("tags(label)").eq("version_id", found.current_version_id).limit(12) as never);
        tags = tagRows.map((row) => (Array.isArray(row.tags) ? row.tags[0]?.label : row.tags?.label) ?? "").filter(Boolean);
      }
      return { article: found, tags };
    },
  });
  const references = useQuery({
    queryKey: [...KEY, "references"],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const [categories, authors] = await Promise.all([
        staffRows<{ id: string; label: string }>(supabase().from("categories").select("id,label").eq("is_active", true).order("sort_order").limit(100) as never),
        staffRows<{ id: string; display_name: string }>(supabase().from("authors").select("id,display_name").order("display_name").limit(100) as never),
      ]);
      return { categories: categories as Option[], authors: authors.map((a) => ({ id: a.id, label: a.display_name })) };
    },
  });

  const story = article.data?.article ?? null;
  const version = story?.current_version ?? null;
  const original = useMemo(() => bodyToText(version?.body), [version?.body]);

  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [body, setBody] = useState("");
  const [bodyTouched, setBodyTouched] = useState(false);
  const [rewrite, setRewrite] = useState(false);
  const [authorId, setAuthorId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [seoTitle, setSeoTitle] = useState("");
  const [seoDescription, setSeoDescription] = useState("");
  const [photo, setPhoto] = useState<PickedPhoto | null>(null);
  const [coverAlt, setCoverAlt] = useState("");
  const [coverCredit, setCoverCredit] = useState("");
  const [coverSource, setCoverSource] = useState("");
  const [coverLicense, setCoverLicense] = useState("");
  const [coverCaption, setCoverCaption] = useState("");
  const [removeCover, setRemoveCover] = useState(false);
  const [tags, setTags] = useState("");
  const [duration, setDuration] = useState<"1" | "6" | "24" | "48">("6");
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  // Fill the form once per loaded text version (a save makes a new version and
  // loads it). Metadata changes such as "Mark as breaking" bump the article's
  // revision but keep the same version, so unsaved edits and a picked photo stay.
  useEffect(() => {
    const ref = articleId ? (story ? `${story.id}:${story.current_version_id ?? story.revision}` : null) : "new";
    if (!ref || ref === loadedFor) return;
    if (version) {
      setTitle(version.title); setSummary(version.summary ?? ""); setBody(original.text); setBodyTouched(false); setRewrite(false);
      setAuthorId(version.author_id); setCategoryId(version.category_id); setSeoTitle(version.seo_title ?? ""); setSeoDescription(version.seo_description ?? "");
      setCoverAlt(version.cover_alt ?? ""); setCoverCredit(version.cover_credit ?? ""); setCoverSource(version.cover_source_url ?? "");
      setCoverLicense(version.cover_license_url ?? ""); setCoverCaption(version.cover_caption ?? ""); setPhoto(null); setRemoveCover(false);
      setTags((article.data?.tags ?? []).join(", "));
    }
    setLoadedFor(ref);
  }, [articleId, story, version, original.text, article.data?.tags, loadedFor]);

  useEffect(() => {
    const refs = references.data;
    if (!refs) return;
    if (!authorId && refs.authors.length === 1) setAuthorId(refs.authors[0].id);
    if (!categoryId && refs.categories[0] && !articleId) setCategoryId(refs.categories[0].id);
  }, [references.data, authorId, categoryId, articleId]);

  // Unsaved text (and a picked photo) survive leaving the app; restored after the saved copy is loaded.
  const draft = useFormDraft(
    `admin-story:${articleId ?? "new"}`,
    { title, summary, body, rewrite, authorId, categoryId, seoTitle, seoDescription, coverAlt, coverCredit, coverSource, coverLicense, coverCaption, removeCover, tags, photo },
    (saved) => {
      setTitle(saved.title ?? ""); setSummary(saved.summary ?? ""); setRewrite(Boolean(saved.rewrite));
      setBody(saved.body ?? ""); setBodyTouched((saved.body ?? "") !== original.text);
      if (saved.authorId) setAuthorId(saved.authorId);
      if (saved.categoryId) setCategoryId(saved.categoryId);
      setSeoTitle(saved.seoTitle ?? ""); setSeoDescription(saved.seoDescription ?? "");
      setCoverAlt(saved.coverAlt ?? ""); setCoverCredit(saved.coverCredit ?? ""); setCoverSource(saved.coverSource ?? "");
      setCoverLicense(saved.coverLicense ?? ""); setCoverCaption(saved.coverCaption ?? ""); setRemoveCover(Boolean(saved.removeCover));
      setTags(saved.tags ?? "");
      // The photo comes back only while its file is still on the phone.
      let keep: PickedPhoto | null = null;
      try { keep = saved.photo?.uri && new File(saved.photo.uri).exists ? saved.photo : null; } catch { keep = null; }
      setPhoto(keep);
    },
    {
      ready: loadedFor !== null && (!articleId || Boolean(story)),
      // The section and author the screen picks by itself are not a draft; typed text or a photo is.
      hasContent: (v) => Boolean(v.photo) || v.removeCover || [v.title, v.summary, v.body, v.seoTitle, v.seoDescription, v.coverAlt, v.coverCredit, v.coverSource, v.coverLicense, v.coverCaption, v.tags].some((text) => Boolean(text?.trim())),
    },
  );

  const { run, busy } = useWebAction([KEY]);

  if (!mayWrite && !mayPublish && !mayUnpublish && !can(capabilities, "article.review")) {
    return <AdminScreen title="Story"><Empty icon="lock-closed-outline" title="Not part of your role" /></AdminScreen>;
  }
  if (articleId && article.isLoading) return <AdminScreen title="Story"><Loading /></AdminScreen>;
  if (articleId && article.error) return <AdminScreen title="Story"><Failed error={article.error} onRetry={() => void article.refetch()} /></AdminScreen>;
  if (articleId && !story) return <AdminScreen title="Story"><Empty icon="trash-outline" title="This story no longer exists" /></AdminScreen>;

  const isLive = Boolean(story?.published_version_id);
  const liveIsCurrent = isLive && story?.published_version_id === story?.current_version_id;
  const draftLike = version ? version.state === "draft" || version.state === "review" : true;
  const hasCover = Boolean(version?.cover_url) && !removeCover;
  const coverNeeded = Boolean(photo) || hasCover;

  const formFields = async () => {
    const textChanged = bodyTouched && (!original.rich || rewrite);
    const bodyValue = articleId && !textChanged && version ? (typeof version.body === "string" ? version.body : JSON.stringify(version.body)) : body;
    const fields: Record<string, string> = {
      title: title.trim(), summary: summary.trim(), body: bodyValue, authorId, categoryId,
      seoTitle: seoTitle.trim(), seoDescription: seoDescription.trim(),
    };
    if (story) { fields.articleId = story.id; fields.revision = String(story.revision); }
    if (coverNeeded) Object.assign(fields, { coverAlt: coverAlt.trim(), coverCredit: coverCredit.trim(), coverSourceUrl: coverSource.trim(), coverLicenseUrl: coverLicense.trim(), coverCaption: coverCaption.trim() });
    if (!photo && hasCover && version?.cover_url) fields.coverUrl = version.cover_url;
    return { ...fields, ...(await photoFields("coverUpload", photo)) };
  };

  // Alt text, credit, source page, licence link and caption are optional; links, when given, must be https.
  const badLink = (value: string) => Boolean(value.trim()) && !/^https:\/\/\S+$/i.test(value.trim());
  const missing = !title.trim() ? "Write a headline." : !body.trim() ? "Write the story text." : !authorId ? "Choose an author." : !categoryId ? "Choose a section." :
    coverNeeded && (badLink(coverSource) || badLink(coverLicense)) ? "Source page and licence links must start with https://, or leave them empty." : null;

  const save = async () => {
    if (!story) {
      const result = await run("news.create", formFields, { tag: "save" });
      if (result) draft.clear();
      const newId = result?.detail?.articleId;
      if (newId) router.replace(`/admin/story?id=${newId}` as never);
      return;
    }
    const action = draftLike && mayWrite ? "news.save-draft" : "news.revise";
    const result = await run(action, formFields, { tag: "save" });
    if (result) { draft.clear(); await article.refetch(); }
  };

  const simple = async (name: string, fields: Record<string, string>, tag: string) => {
    const result = await run(name, { articleId: story!.id, revision: String(story!.revision), ...fields }, { tag });
    if (result) await article.refetch();
    return result;
  };

  const refs = references.data;
  const saveLabel = !story ? (mayPublish ? "Save & publish" : "Save draft") : draftLike && mayWrite ? (mayPublish ? "Save & publish" : "Save") : (mayPublish ? "Save correction & publish" : "Save correction");

  return (
    <AdminScreen title={story ? "Edit story" : "New story"} subtitle={story ? `/news/${story.slug}` : "Saved stories appear in the Newsroom"} onRefresh={story ? () => article.refetch() : undefined}>
      {draft.restored ? <DraftRestored onDiscard={draft.discard} /> : null}
      {story ? (
        <Card>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            <Pill label={liveIsCurrent ? "Live" : isLive ? "Live · newer changes not published" : version?.state === "review" ? "In review" : "Draft"} tone={liveIsCurrent ? "success" : isLive ? "warning" : "neutral"} />
            {story.is_breaking ? <Pill label="Breaking" tone="live" /> : null}
            <Pill label={`Revision ${story.revision}`} />
          </View>
          {isLive ? <Button label="Open the public story" size="sm" variant="ghost" icon="open-outline" onPress={() => void openInApp(siteLink(`/news/${story.slug}`))} /> : null}
        </Card>
      ) : null}

      <Section title="Story">
        <Card>
          <Field label="Headline" value={title} onChangeText={setTitle} maxLength={200} placeholder="Market traders return after flooding" />
          <Field label="Summary" hint="One or two sentences shown on lists and in alerts." value={summary} onChangeText={setSummary} multiline maxLength={1000} />
          {original.rich && !rewrite ? (
            <Banner tone="info" text="This story has formatting (headings, bold, links or pictures) from the website. Leave the text as it is to keep it, or choose Rewrite text to edit it here as plain paragraphs." />
          ) : null}
          <Field
            label="Story text"
            hint="Leave a blank line between paragraphs."
            value={body}
            onChangeText={(next) => { setBody(next); setBodyTouched(true); }}
            multiline
            editable={!original.rich || rewrite}
            maxLength={60_000}
            style={{ minHeight: 220 }}
          />
          {original.rich && !rewrite ? (
            <Button label="Rewrite text (removes formatting)" size="sm" variant="secondary" onPress={() => void confirmDialog({ title: "Remove the formatting?", message: "Headings, bold, links and pictures inside the text will be lost when you save.", confirmLabel: "Rewrite text", destructive: true }).then((ok) => { if (ok) setRewrite(true); })} />
          ) : null}
        </Card>
      </Section>

      <Section title="Section and author">
        <Card>
          {!refs ? <Loading /> : (
            <>
              <Choice label="Section" value={categoryId} onChange={setCategoryId} options={refs.categories.map((c) => ({ value: c.id, label: c.label }))} />
              <Choice label="Author" value={authorId} onChange={setAuthorId} options={refs.authors.map((a) => ({ value: a.id, label: a.label }))} />
            </>
          )}
        </Card>
      </Section>

      <Section title="Cover photo" note="Optional. Every detail below is optional too; alt text helps blind readers and a credit thanks the photographer.">
        <Card>
          <PhotoField label="Cover" photo={photo} currentUrl={hasCover ? version?.cover_url : null} onChange={(next) => { setPhoto(next); if (next) setRemoveCover(false); }} />
          {hasCover && !photo ? <Button label="Remove the cover" size="sm" variant="ghost" icon="trash-outline" onPress={() => setRemoveCover(true)} /> : null}
          {coverNeeded ? (
            <>
              <Field label="Alt text (optional)" hint="What the photo shows, for screen readers." value={coverAlt} onChangeText={setCoverAlt} maxLength={500} />
              <Field label="Credit (optional)" value={coverCredit} onChangeText={setCoverCredit} maxLength={300} placeholder="Photo: Ade Bello / EPE LAWA" />
              <Field label="Source page (optional, https)" value={coverSource} onChangeText={setCoverSource} autoCapitalize="none" keyboardType="url" maxLength={2048} />
              <Field label="Licence link (optional, https)" value={coverLicense} onChangeText={setCoverLicense} autoCapitalize="none" keyboardType="url" maxLength={2048} />
              <Field label="Caption (optional)" value={coverCaption} onChangeText={setCoverCaption} maxLength={500} />
            </>
          ) : null}
        </Card>
      </Section>

      <Section title="Search engines" note="Optional. Leave empty to use the headline and summary.">
        <Card>
          <Field label="Search title" value={seoTitle} onChangeText={setSeoTitle} maxLength={70} />
          <Field label="Search description" value={seoDescription} onChangeText={setSeoDescription} multiline maxLength={200} />
        </Card>
      </Section>

      {missing ? <Meta>{missing}</Meta> : null}
      {(mayWrite || (story && can(capabilities, "article.review"))) ? (
        <Button label={saveLabel} icon="cloud-upload-outline" fullWidth loading={busy === "save"} disabled={Boolean(missing) || Boolean(busy)} onPress={() => void save()} />
      ) : null}
      {story && !draftLike ? <Meta>{mayPublish ? "Saving a live story creates a correction and publishes it straight away." : "Saving a live story creates a correction for an editor to publish."}</Meta> : null}

      {story ? (
        <>
          {mayPublish && !liveIsCurrent ? (
            <Section title="Publish">
              <Card>
                <AppText variant="small" tone="muted">{isLive ? "Readers still see the older version. Publish to show the latest changes." : "Publish this story on the website and in the app. Members with news alerts on get a notification."}</AppText>
                <Button label="Publish now" icon="send-outline" loading={busy === "publish"} disabled={Boolean(busy)} onPress={() => void simple("news.publish", {}, "publish")} />
              </Card>
            </Section>
          ) : null}

          {mayPublish && isLive ? (
            <Section title="Breaking news" note="Shows the red Breaking label and the ticker on the home page.">
              <Card>
                {story.is_breaking ? (
                  <>
                    <Meta>{story.breaking_until ? `Breaking until ${new Date(story.breaking_until).toLocaleString()}` : "Marked as breaking"}</Meta>
                    <Button label="Stop breaking label" variant="secondary" loading={busy === "breaking"} disabled={Boolean(busy)} onPress={() => void simple("news.breaking", { operation: "disable" }, "breaking")} />
                  </>
                ) : (
                  <>
                    <Choice label="For how long" value={duration} onChange={setDuration} options={[{ value: "1", label: "1 hour" }, { value: "6", label: "6 hours" }, { value: "24", label: "1 day" }, { value: "48", label: "2 days" }]} />
                    <Button label="Mark as breaking" variant="danger" icon="flash-outline" loading={busy === "breaking"} disabled={Boolean(busy)} onPress={() => void simple("news.breaking", { operation: "enable", duration }, "breaking")} />
                  </>
                )}
              </Card>
            </Section>
          ) : null}

          {mayTag ? (
            <Section title="Topics" note="Up to 12, separated by commas. Readers can filter news by topic.">
              <Card>
                <Field label="Topics" value={tags} onChangeText={setTags} placeholder="markets, flooding, education" maxLength={600} autoCapitalize="none" />
                <Button label="Save topics" size="sm" variant="secondary" loading={busy === "tags"} disabled={Boolean(busy)} onPress={() => void simple("news.tags", { tags }, "tags")} />
              </Card>
            </Section>
          ) : null}

          {mayPublish || mayUnpublish ? (
            <Section title="Take down">
              <Card tone="danger">
                {mayUnpublish && isLive ? (
                  <>
                    <AppText variant="small" tone="muted">Unpublishing hides the story from readers. You can publish it again later.</AppText>
                    <Button label="Unpublish" variant="secondary" icon="eye-off-outline" loading={busy === "unpublish"} disabled={Boolean(busy)} onPress={() => void confirmDialog({ title: "Unpublish this story?", message: "Readers will no longer see it on the website or in the app.", confirmLabel: "Unpublish", destructive: true, icon: "eye-off-outline" }).then((ok) => { if (ok) void simple("news.unpublish", { confirmUnpublish: "yes" }, "unpublish"); })} />
                  </>
                ) : null}
                <AppText variant="small" tone="muted">Deleting removes the story and every version for good.</AppText>
                <Actions>
                  <Button label="Delete forever" variant="danger" icon="trash-outline" loading={busy === "delete"} disabled={Boolean(busy)} onPress={() => void confirmDialog({ title: "Delete this story forever?", message: "The story, its versions and its topics are removed. This cannot be undone.", confirmLabel: "Delete forever", destructive: true, icon: "trash-outline" }).then(async (ok) => {
                    if (!ok) return;
                    // Someone may have saved a newer version while this was open: do not delete what you have not seen.
                    const seen = story.revision;
                    const latest = await supabase().from("articles").select("revision").eq("id", story.id).maybeSingle();
                    if (latest.error || (latest.data as { revision?: number } | null)?.revision !== seen) {
                      showToast(latest.error ? "Could not check the story. Try again." : "Someone changed this story. Check the new version first.", { icon: "alert-circle-outline" });
                      void article.refetch();
                      return;
                    }
                    const result = await run("news.delete", { articleId: story.id, confirmDelete: "yes" }, { tag: "delete" });
                    if (result) router.back();
                  })} />
                </Actions>
              </Card>
            </Section>
          ) : null}
        </>
      ) : null}
    </AdminScreen>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
