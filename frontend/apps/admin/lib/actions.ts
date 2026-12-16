"use server";
import { parseBulkTargets } from "./bulk-publish";
import { articleTags, articleTagsError } from "./news-hashtags";
import { revalidatePath } from "next/cache";
import { refreshPublic } from "./public-refresh";
import { adminRedirect as redirect } from "./admin-redirect";
import { after } from "next/server";
import { createClient, createStaffClient } from "./supabase";
import { adminHref } from "./admin-path";
import { hasConfirmedArticleUnpublish } from "./article-publication-state";
import { publicMediaUrl } from "../../main/lib/media";
import { pushSenderReady } from "../../main/lib/web-push-send";
import { normalizeExternalNewsCoverUrl } from "../../main/lib/news-cover-url.mjs";
import { deleteMediaObject, mediaExtensionFor, putMediaObject } from "./media-r2";
import { hasUploadedFile, STAGED_UNREADABLE_MESSAGE, uploadedFile } from "./staged-upload";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type CoverFields = {
  coverUrl: string | null;
  coverAlt: string | null;
  coverCredit: string | null;
  coverSourceUrl: string | null;
  coverLicenseUrl: string | null;
  coverCaption: string | null;
};
type ArticleFields = CoverFields & {
  articleId: string;
  revision: number;
  title: string;
  summary: string | null;
  body: Record<string, unknown>;
  authorId: string;
  categoryId: string;
  seoTitle: string | null;
  seoDescription: string | null;
  sourceUrl: string | null;
};

function rawText(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}
function text(formData: FormData, name: string, max: number): string {
  return rawText(formData, name).slice(0, max);
}
/** Fire-and-forget web-push dispatch after a successful publish; never blocks or fails publication. */
function pushOrigin(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://epelawa.com").replace(/\/+$/, "");
}
async function dispatchNewsroomPush(supabase: Awaited<ReturnType<typeof createClient>>, articleId: string): Promise<void> {
  if (!pushSenderReady()) return;
  try {
    const read = await supabase.from("published_articles").select("title,summary,slug").eq("id", articleId).maybeSingle();
    const article = read.data;
    if (!article || typeof article.slug !== "string" || !article.slug) return;
    const response = await fetch(`${pushOrigin()}/api/push/dispatch`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${process.env.PUSH_DISPATCH_SECRET?.trim() ?? ""}`,
      },
      body: JSON.stringify({
        kind: "news_published",
        title: article.title.slice(0, 140),
        body: (article.summary?.trim() || "A new story was just published on EPE LAWA.").slice(0, 1000),
        url: `/news/${article.slug}`,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) console.error("push dispatch failed", { status: response.status });
  } catch (error) {
    console.error("push dispatch unavailable", { message: error instanceof Error ? error.message : "" });
  }
}
function nullCoverFields(): CoverFields {
  return { coverUrl: null, coverAlt: null, coverCredit: null, coverSourceUrl: null, coverLicenseUrl: null, coverCaption: null };
}
const COVER_UPLOAD_MAX_BYTES = 26_214_400;
const COVER_UPLOAD_ERRORS: Record<string, string> = {
  unconfigured: "Image storage is not configured, so direct uploads are unavailable. Link a public HTTPS image instead.",
  invalid_file: "That file type cannot be used as a cover. Upload a JPEG, PNG, WebP or AVIF image.",
  too_large: "That image is too large. Upload a cover smaller than 26 MB.",
  invalid: "Check the cover details: the source page and licence link must be public HTTPS links, and the text fields must be shorter.",
  storage_failed: "The image could not be stored right now. Check your connection and try again.",
};
/** The cover sent with the form, or the one the browser uploaded straight to storage. */
function coverUploadFile(formData: FormData): Promise<File | null | "unreadable"> {
  return uploadedFile(formData, "coverUpload");
}
type UploadedCoverMetadata = { state: "ok"; fields: CoverFields } | { state: "error"; message: string };
function uploadedCoverMetadata(formData: FormData): UploadedCoverMetadata {
  const rawAlt = rawText(formData, "coverAlt");
  const rawCredit = rawText(formData, "coverCredit");
  const rawSource = rawText(formData, "coverSourceUrl");
  const rawLicense = rawText(formData, "coverLicenseUrl");
  const rawCaption = rawText(formData, "coverCaption");
  // Alt text, credit, source page, licence link and caption are all optional; whatever is
  // given must still be a safe HTTPS link (source / licence) and within the length caps.
  const sourceUrl = rawSource ? normalizeExternalNewsCoverUrl(rawSource) : null;
  const licenseUrl = rawLicense ? normalizeExternalNewsCoverUrl(rawLicense) : null;
  if (
    rawAlt.length > 500 || rawCredit.length > 300 || rawCaption.length > 500 ||
    (rawSource && !sourceUrl) || (rawLicense && !licenseUrl)
  ) return { state: "error", message: COVER_UPLOAD_ERRORS.invalid };
  return { state: "ok", fields: { coverUrl: "", coverAlt: rawAlt || null, coverCredit: rawCredit || null, coverSourceUrl: sourceUrl, coverLicenseUrl: licenseUrl, coverCaption: rawCaption || null } };
}
type StoredCover = { fields: CoverFields } | { error: string };
async function storeCoverUpload(formData: FormData, file: File): Promise<StoredCover> {
  const meta = uploadedCoverMetadata(formData);
  if (meta.state === "error") return { error: meta.message };
  if (file.size > COVER_UPLOAD_MAX_BYTES) return { error: COVER_UPLOAD_ERRORS.too_large };
  const extension = mediaExtensionFor(file.type);
  if (!extension) return { error: COVER_UPLOAD_ERRORS.invalid_file };
  const now = new Date();
  const period = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const random = Array.from(crypto.getRandomValues(new Uint8Array(6)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const stem = file.name.replace(/\.[^.]*$/, "").replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase().slice(0, 60) || "cover";
  const objectKey = `media/covers/${period}/${random}-${stem}${extension}`;
  const written = await putMediaObject("public", objectKey, await file.arrayBuffer(), file.type);
  if (written.state !== "ready") return { error: COVER_UPLOAD_ERRORS.storage_failed };
  const supabase = await createStaffClient();
  const publicUrl = publicMediaUrl(written.key);
  if (!publicUrl) {
    await deleteMediaObject("public", written.key);
    return { error: COVER_UPLOAD_ERRORS.unconfigured };
  }
  try {
    const { error } = await supabase.rpc("media_asset_create", {
      // media_assets only accepts image / video_thumb / document; "cover" made every upload fail.
      p_kind: "image",
      p_title: stem.replace(/-/g, " ").slice(0, 180),
      p_credit: meta.fields.coverCredit ?? null,
      p_rights_note: meta.fields.coverLicenseUrl,
      p_bucket: "public",
      p_object_key: written.key,
      p_mime_type: written.mimeType,
      p_byte_size: written.size,
      p_width: written.width,
      p_height: written.height,
      p_alt_text: meta.fields.coverAlt ?? null,
    });
    if (error) {
      console.error("media_asset_create failed for uploaded cover", { code: error.code });
      await deleteMediaObject("public", written.key);
      return { error: COVER_UPLOAD_ERRORS.storage_failed };
    }
  } catch (error) {
    console.error("media_asset_create failed for uploaded cover", { error: queryErrorCode(error) });
    await deleteMediaObject("public", written.key);
    return { error: COVER_UPLOAD_ERRORS.storage_failed };
  }
  return { fields: { ...meta.fields, coverUrl: publicUrl } };
}
function coverFields(formData: FormData): CoverFields | null {
  const rawUrl = rawText(formData, "coverUrl");
  if (rawUrl.length > 2048) return null;
  if (!rawUrl) return nullCoverFields();

  const url = normalizeExternalNewsCoverUrl(rawUrl);
  const rawAlt = rawText(formData, "coverAlt");
  const rawCredit = rawText(formData, "coverCredit");
  const rawSource = rawText(formData, "coverSourceUrl");
  const rawLicense = rawText(formData, "coverLicenseUrl");
  const rawCaption = rawText(formData, "coverCaption");
  if (
    !url || rawAlt.length > 500 || rawCredit.length > 300 ||
    rawSource.length > 2048 || rawLicense.length > 2048 || rawCaption.length > 500
  ) return null;
  // Optional details: only checked when given.
  const sourceUrl = rawSource ? normalizeExternalNewsCoverUrl(rawSource) : null;
  const licenseUrl = rawLicense ? normalizeExternalNewsCoverUrl(rawLicense) : null;
  if ((rawSource && !sourceUrl) || (rawLicense && !licenseUrl)) return null;
  return {
    coverUrl: url,
    coverAlt: rawAlt || null,
    coverCredit: rawCredit || null,
    coverSourceUrl: sourceUrl,
    coverLicenseUrl: licenseUrl,
    coverCaption: rawCaption || null,
  };
}
function invalidCover(formData: FormData): boolean {
  const linkedUrl = rawText(formData, "coverUrl");
  const upload = hasUploadedFile(formData, "coverUpload");
  if (linkedUrl && upload) return true;
  if (upload) return uploadedCoverMetadata(formData).state === "error";
  return coverFields(formData) === null;
}
/** The "original story link" must be a public HTTPS address (the editor hints; the server gates). */
function invalidSource(formData: FormData): boolean {
  const source = rawText(formData, "sourceUrl");
  return source !== "" && !/^https:\/\/[^\s]+$/.test(source);
}
/** Keep the story's original-report link in step with the saved version (20270205092000). Never fails the save. */
async function setArticleSource(supabase: Awaited<ReturnType<typeof createStaffClient>>, articleId: string, sourceUrl: string | null): Promise<void> {
  try {
    const { error } = await supabase.rpc("article_source_set", { p_article_id: articleId, p_source_url: sourceUrl });
    if (error) console.error("article source set failed", { code: error.code });
  } catch (error) {
    console.error("article source set failed", { code: queryErrorCode(error) });
  }
}
function articleBody(value: string): Record<string, unknown> | null {
  const source = value.trim();
  if (!source) return null;
  try {
    const parsed: unknown = JSON.parse(source);
    if (
      parsed && typeof parsed === "object" && !Array.isArray(parsed) &&
      (parsed as { type?: unknown }).type === "doc" &&
      Array.isArray((parsed as { content?: unknown }).content)
    ) return parsed as Record<string, unknown>;
  } catch {
    // The editor accepts plain text too; render it as safe paragraph nodes below.
  }
  const paragraphs = source
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph) => ({ type: "paragraph", content: [{ type: "text", text: paragraph }] }));
  return { type: "doc", content: paragraphs };
}
function articleFields(formData: FormData): ArticleFields | null {
  const articleId = text(formData, "articleId", 64);
  const revision = Number(text(formData, "revision", 24));
  const title = text(formData, "title", 200);
  const body = articleBody(text(formData, "body", 100_000));
  const authorId = text(formData, "authorId", 64);
  const categoryId = text(formData, "categoryId", 64);
  const cover = coverFields(formData);
  if (!cover) return null;
  if (
    !UUID.test(articleId) || !Number.isSafeInteger(revision) || revision < 1 ||
    !title || !body || !UUID.test(authorId) || !UUID.test(categoryId)
  ) return null;
  return {
    articleId,
    revision,
    title,
    summary: text(formData, "summary", 1000) || null,
    body,
    authorId,
    categoryId,
    seoTitle: text(formData, "seoTitle", 70) || null,
    seoDescription: text(formData, "seoDescription", 200) || null,
    sourceUrl: text(formData, "sourceUrl", 500) || null,
    ...cover,
  };
}
function coverRpcFields(fields: CoverFields) {
  return {
    p_cover_url: fields.coverUrl,
    p_cover_alt: fields.coverAlt,
    p_cover_credit: fields.coverCredit,
    p_cover_source_url: fields.coverSourceUrl,
    p_cover_license_url: fields.coverLicenseUrl,
    p_cover_caption: fields.coverCaption,
  };
}
function queryErrorCode(error: unknown): string {
  if (error && typeof error === "object" && "code" in error && typeof error.code === "string") return error.code;
  return "unavailable";
}
async function fail(path: string): Promise<never> {
  return await redirect(adminHref(path));
}

async function createArticleCore(formData: FormData): Promise<{ status: "error" | "uncertain"; message: string } | { status: "success"; articleId: string }> {
  const title = text(formData, "title", 200);
  const summary = text(formData, "summary", 1000) || null;
  const body = articleBody(text(formData, "body", 100_000));
  const authorId = text(formData, "authorId", 64);
  const categoryId = text(formData, "categoryId", 64);
  const seoTitle = text(formData, "seoTitle", 70) || null;
  const seoDescription = text(formData, "seoDescription", 200) || null;
  const sourceUrl = text(formData, "sourceUrl", 500) || null;
  if (sourceUrl && !/^https:\/\/[^\s]+$/.test(sourceUrl)) return { status: "error", message: "The original story link must be a public HTTPS address." };
  const tagsRaw = rawText(formData, "tags");
  const tagError = articleTagsError(tagsRaw);
  if (tagError) return { status: "error", message: tagError };
  const tags = articleTags(tagsRaw);
  const coverUpload = await coverUploadFile(formData);
  if (coverUpload === "unreadable") return { status: "error", message: STAGED_UNREADABLE_MESSAGE };
  if (coverUpload && rawText(formData, "coverUrl")) return { status: "error", message: "Choose only one cover source: a link or an upload, not both." };
  let cover: CoverFields | null = null;
  if (coverUpload) {
    const stored = await storeCoverUpload(formData, coverUpload);
    if ("error" in stored) return { status: "error", message: stored.error };
    cover = stored.fields;
  } else {
    cover = coverFields(formData);
    if (!cover) return { status: "error", message: "To add a cover image, link a safe public HTTPS image. Source and licence links, if given, must be HTTPS too." };
  }
  if (!title || !body || !UUID.test(authorId) || !UUID.test(categoryId)) return { status: "error", message: "Add a headline, article body, author and category." };

  let articleId: string | null = null;
  let errorCode: string | null = null;
  let uncertain = false;
  let tagPayloadRejected = false;
  const supabase = await createStaffClient();
  try {
    const args = {
      p_title: title,
      p_summary: summary,
      p_body: body,
      p_author_id: authorId,
      p_category_id: categoryId,
      p_seo_title: seoTitle,
      p_seo_description: seoDescription,
      ...coverRpcFields(cover),
    };
    const result = tags.length
      ? await supabase.rpc("article_create_with_hashtags", { ...args, p_tags: tags })
      : await supabase.rpc("article_create_with_cover", args);
    if (result.error) {
      errorCode = result.error.code;
      tagPayloadRejected = result.error.message === "tags_payload_invalid";
    }
    else if (typeof result.data === "string" && UUID.test(result.data)) articleId = result.data;
    else uncertain = true;
  } catch (error) {
    errorCode = queryErrorCode(error);
    uncertain = true;
  }
  if (!articleId) {
    if (tagPayloadRejected) return { status: "error", message: "Check the hashtags and try again." };
    if (errorCode && !/^(22[0-9A-Z]{3}|23[0-9A-Z]{3}|42501)$/.test(errorCode)) uncertain = true;
    if (uncertain) return { status: "uncertain", message: "We could not confirm whether the article was saved. Check the newsroom list before trying again to avoid a duplicate." };
    return { status: "error", message: errorCode === "22023" ? "Check the cover details and try again." : "The article was not saved. Check your access and try again." };
  }
  revalidatePath(adminHref("/newsroom"));
  if (sourceUrl) await setArticleSource(supabase, articleId, sourceUrl);
  return { status: "success", articleId };
}


export async function createArticle(formData: FormData): Promise<void> {
  const result = await createArticleCore(formData);
  if (result.status === "success") {
    const supabase = await createStaffClient();
    const published = await autoPublishArticle(supabase, result.articleId);
    if (published) {
      refreshPublic("news");
      return await redirect(adminHref(`/newsroom/${result.articleId}?published=1`));
    }
    return await redirect(adminHref(`/newsroom/${result.articleId}?created=1`));
  }
  return await fail(result.status === "uncertain" ? "/newsroom/new?error=uncertain" : "/newsroom/new?error=1");
}
export async function createArticleWithFeedback(formData: FormData): Promise<{ status: "error" | "uncertain"; message: string } | { status: "success"; articleId: string; published: boolean }> {
  const result = await createArticleCore(formData);
  if (result.status !== "success") return result;
  const supabase = await createStaffClient();
  const published = await autoPublishArticle(supabase, result.articleId);
  if (published) {
    refreshPublic("news");
  }
  return { ...result, published };
}

type EditResult = { status: "error" | "uncertain"; message: string } | { status: "success"; articleId: string; outcome: "saved" | "revised" | "published"; revision?: number };
function editFailure(code: string | null, uncertain: boolean): EditResult {
  if (uncertain || !code || !/^(22[0-9A-Z]{3}|23[0-9A-Z]{3}|40001|42501)$/.test(code)) return { status: "uncertain", message: "We could not confirm whether your changes were saved. Open this article in a new tab and check its revision before retrying." };
  if (code === "40001") return { status: "error", message: "This article changed since you opened it. Copy your work, then reload and review the latest revision." };
  return { status: "error", message: code === "22023" ? "Check the cover and article details." : "The changes were not saved. Check your access and the current revision." };
}
async function saveDraftCore(formData: FormData): Promise<EditResult> {
  const requestedArticleId = text(formData, "articleId", 64);
  if (invalidCover(formData)) return { status: "error", message: "Check the cover photo: its link, and any source or licence link, must be public HTTPS addresses." };
  if (invalidSource(formData)) return { status: "error", message: "The original story link must be a public HTTPS address." };
  const fields = articleFields(formData);
  if (!fields) return { status: "error", message: "Check the headline, body, author and category. Reload if the revision is invalid." };
  const coverUpload = await coverUploadFile(formData);
  if (coverUpload === "unreadable") return { status: "error", message: STAGED_UNREADABLE_MESSAGE };
  if (coverUpload) {
    const stored = await storeCoverUpload(formData, coverUpload);
    if ("error" in stored) return { status: "error", message: stored.error };
    Object.assign(fields, stored.fields);
  }

  let errorCode: string | null = null;
  let uncertain = false;
  let savedRevision: number | undefined;
  const supabase = await createStaffClient();
  try {
    const saved = await supabase.rpc("article_draft_update_with_cover", {
      p_article_id: fields.articleId,
      p_expected_revision: fields.revision,
      p_title: fields.title,
      p_summary: fields.summary,
      p_body: fields.body,
      p_author_id: fields.authorId,
      p_category_id: fields.categoryId,
      p_seo_title: fields.seoTitle,
      p_seo_description: fields.seoDescription,
      ...coverRpcFields(fields),
    });
    if (saved.error) errorCode = saved.error.code;
    else if (typeof saved.data !== "number") uncertain = true;
    else savedRevision = saved.data;
  } catch (error) {
    errorCode = queryErrorCode(error);
    uncertain = true;
  }
  if (errorCode || uncertain) {
    console.error("article draft save failed", { code: errorCode });
    return editFailure(errorCode, uncertain);
  }
  revalidatePath(adminHref(`/newsroom/${fields.articleId}`));
  revalidatePath(adminHref("/newsroom"));
  await setArticleSource(supabase, fields.articleId, fields.sourceUrl);
  return { status: "success", articleId: fields.articleId, outcome: "saved", revision: savedRevision };
}

/** Publish immediately after a save. Never fails the save: falls back to the private state. */
async function autoPublishArticle(supabase: Awaited<ReturnType<typeof createClient>>, articleId: string, revision?: number): Promise<boolean> {
  try {
    let expected = revision;
    if (!Number.isSafeInteger(expected) || (expected as number) < 1) {
      const read = await supabase.from("articles").select("revision").eq("id", articleId).maybeSingle();
      if (read.error || !read.data || typeof read.data.revision !== "number") return false;
      expected = read.data.revision;
    }
    const { error } = await supabase.rpc("article_publish", { p_article_id: articleId, p_expected_revision: expected });
    if (!error) after(() => dispatchNewsroomPush(supabase, articleId));
    return !error;
  } catch {
    return false;
  }
}

async function reviseArticleCore(formData: FormData): Promise<EditResult> {
  const requestedArticleId = text(formData, "articleId", 64);
  if (invalidCover(formData)) return { status: "error", message: "Check the cover photo: its link, and any source or licence link, must be public HTTPS addresses." };
  if (invalidSource(formData)) return { status: "error", message: "The original story link must be a public HTTPS address." };
  const fields = articleFields(formData);
  if (!fields) return { status: "error", message: "Check the headline, body, author and category. Reload if the revision is invalid." };
  const revisionUpload = await coverUploadFile(formData);
  if (revisionUpload === "unreadable") return { status: "error", message: STAGED_UNREADABLE_MESSAGE };
  if (revisionUpload) {
    const stored = await storeCoverUpload(formData, revisionUpload);
    if ("error" in stored) return { status: "error", message: stored.error };
    Object.assign(fields, stored.fields);
  }

  let errorCode: string | null = null;
  let uncertain = false;
  const supabase = await createStaffClient();
  try {
    const { error } = await supabase.rpc("article_revise_with_cover", {
      p_article_id: fields.articleId,
      p_expected_revision: fields.revision,
      p_title: fields.title,
      p_summary: fields.summary,
      p_body: fields.body,
      p_author_id: fields.authorId,
      p_category_id: fields.categoryId,
      p_seo_title: fields.seoTitle,
      p_seo_description: fields.seoDescription,
      ...coverRpcFields(fields),
    });
    if (error) errorCode = error.code;
  } catch (error) {
    errorCode = queryErrorCode(error);
    uncertain = true;
  }
  if (errorCode || uncertain) {
    console.error("article revision failed", { code: errorCode });
    return editFailure(errorCode, uncertain);
  }
  revalidatePath(adminHref(`/newsroom/${fields.articleId}`));
  revalidatePath(adminHref("/newsroom"));
  await setArticleSource(supabase, fields.articleId, fields.sourceUrl);
  return { status: "success", articleId: fields.articleId, outcome: "revised" };
}

/** Save + publish in one action: the reader-visible outcome of every save. */
async function publishAfterSave(result: EditResult, outcome: "saved" | "revised"): Promise<EditResult> {
  if (result.status !== "success") return result;
  const supabase = await createStaffClient();
  const published = await autoPublishArticle(supabase, result.articleId, result.revision);
  if (!published) return result;
  refreshPublic("news");
  return { ...result, outcome: "published" };
}

export async function saveDraftWithFeedback(formData: FormData): Promise<EditResult> { return publishAfterSave(await saveDraftCore(formData), "saved"); }
export async function reviseArticleWithFeedback(formData: FormData): Promise<EditResult> { return publishAfterSave(await reviseArticleCore(formData), "revised"); }
export async function saveDraft(formData: FormData): Promise<void> {
  const result = await publishAfterSave(await saveDraftCore(formData), "saved");
  if (result.status === "success") return await redirect(adminHref(`/newsroom/${result.articleId}?${result.outcome}=1`));
  const id = text(formData, "articleId", 64);
  return await fail(UUID.test(id) ? `/newsroom/${id}?error=${result.status === "uncertain" ? "uncertain" : "save"}` : "/newsroom?error=invalid");
}
export async function reviseArticle(formData: FormData): Promise<void> {
  const result = await publishAfterSave(await reviseArticleCore(formData), "revised");
  if (result.status === "success") return await redirect(adminHref(`/newsroom/${result.articleId}?${result.outcome}=1`));
  const id = text(formData, "articleId", 64);
  return await fail(UUID.test(id) ? `/newsroom/${id}?error=${result.status === "uncertain" ? "uncertain" : "revise"}` : "/newsroom?error=invalid");
}

export async function publishArticle(formData: FormData): Promise<void> {
  await articleTransition(formData, "article_publish", "published");
}

/**
 * Publishes exactly the drafts the editor confirmed (see lib/bulk-publish): the
 * same ids, at the revision and version that were on screen. Unlisted drafts and
 * anything edited since stay private.
 */
export async function publishAllDrafts(formData: FormData): Promise<void> {
  const supabase = await createStaffClient();
  const allowed = await supabase.rpc("has_capability", { p_capability: "article.publish" });
  if (allowed.error || allowed.data !== true) return await fail(`${adminHref("/newsroom")}?error=publish_denied`);
  const targets = parseBulkTargets(formData.getAll("target"));
  if (!targets.length) return await fail(`${adminHref("/newsroom")}?error=publish_stale`);
  const { data, error } = await supabase
    .from("articles")
    .select("id, revision, current_version_id, published_version_id, current_version:current_version_id ( state )")
    .in("id", targets.map((target) => target.id));
  if (error) return await fail(`${adminHref("/newsroom")}?error=publish`);
  const rows = new Map(((data ?? []) as unknown as {
    id: string;
    revision: number;
    current_version_id: string | null;
    published_version_id: string | null;
    current_version: { state: string } | null;
  }[]).map((row) => [row.id.toLowerCase(), row]));
  let published = 0;
  let skipped = 0;
  for (const target of targets) {
    const article = rows.get(target.id);
    const unchanged = article
      && article.revision === target.revision
      && article.current_version_id?.toLowerCase() === target.versionId
      && article.published_version_id !== article.current_version_id
      && article.current_version?.state !== "rejected";
    // article_publish also checks the revision, so a change between this read and the call is refused too.
    if (unchanged && (await autoPublishArticle(supabase, target.id, target.revision))) published += 1;
    else skipped += 1;
  }
  revalidatePath(adminHref("/newsroom"));
  if (published) refreshPublic("news");
  return await redirect(`${adminHref("/newsroom")}?published=${published}${skipped ? `&skipped=${skipped}` : ""}`);
}
export async function unpublishArticle(formData: FormData): Promise<void> {
  const articleId = text(formData, "articleId", 64);
  if (!UUID.test(articleId)) return await fail("/newsroom?error=invalid");
  if (!hasConfirmedArticleUnpublish(rawText(formData, "confirmUnpublish"))) {
    return await fail(`/newsroom/${articleId}?error=unpublish_confirmation`);
  }
  await articleTransition(formData, "article_unpublish", "unpublished");
}
async function deleteArticleCore(formData: FormData): Promise<void> {
  const articleId = text(formData, "articleId", 64);
  if (!UUID.test(articleId)) return await fail("/newsroom?error=invalid");
  let errorCode: string | null = null;
  const supabase = await createStaffClient();
  try {
    const { error } = await supabase.rpc("newsroom_article_delete", { p_article_id: articleId });
    if (error) errorCode = error.code;
  } catch (error) {
    errorCode = queryErrorCode(error);
  }
  if (errorCode) {
    console.error("article delete failed", { code: errorCode });
    return await fail(`/newsroom/${articleId}?error=delete`);
  }
  revalidatePath(adminHref("/newsroom"));
  refreshPublic("news");
  return await redirect(adminHref("/newsroom?deleted=1"));
}
export async function deleteArticle(formData: FormData): Promise<void> {
  const articleId = text(formData, "articleId", 64);
  const confirmed = rawText(formData, "confirmDelete");
  if (!UUID.test(articleId)) return await fail("/newsroom?error=invalid");
  if (!hasConfirmedArticleUnpublish(confirmed)) {
    return await fail(`/newsroom/${articleId}?error=delete_confirmation`);
  }
  await deleteArticleCore(formData);
}
async function articleTransition(
  formData: FormData,
  rpcName: "article_publish" | "article_unpublish",
  outcome: "published" | "unpublished",
): Promise<void> {
  const articleId = text(formData, "articleId", 64);
  const revision = Number(text(formData, "revision", 24));
  if (!UUID.test(articleId) || !Number.isSafeInteger(revision) || revision < 1) return await fail("/newsroom?error=invalid");

  let errorCode: string | null = null;
  const supabase = await createStaffClient();
  try {
    const { error } = await supabase.rpc(rpcName, { p_article_id: articleId, p_expected_revision: revision });
    if (error) errorCode = error.code;
    else if (rpcName === "article_publish") after(() => dispatchNewsroomPush(supabase, articleId));
  } catch (error) {
    errorCode = queryErrorCode(error);
  }
  if (errorCode) {
    console.error(`article ${outcome} transition failed`, { code: errorCode });
    return await fail(`/newsroom/${articleId}?error=${outcome}`);
  }
  revalidatePath(adminHref(`/newsroom/${articleId}`));
  revalidatePath(adminHref("/newsroom"));
  refreshPublic("news");
  return await redirect(adminHref(`/newsroom/${articleId}?${outcome}=1`));
}

/** Mark only an already-public story. Expiry is computed server-side from an allowed duration. */
export async function setArticleBreaking(formData: FormData): Promise<void> {
  const articleId = text(formData, "articleId", 64);
  const revision = Number(text(formData, "revision", 24));
  const operation = text(formData, "operation", 16);
  const duration = text(formData, "duration", 8);
  if (!UUID.test(articleId) || !Number.isSafeInteger(revision) || revision < 1) return await fail("/newsroom?error=invalid");
  if (operation !== "enable" && operation !== "disable") return await fail(`/newsroom/${articleId}?error=breaking`);
  if (operation === "enable" && !["1", "6", "24", "48"].includes(duration)) return await fail(`/newsroom/${articleId}?error=breaking`);
  const until = operation === "enable" ? new Date(Date.now() + Number(duration) * 60 * 60 * 1000).toISOString() : null;
  let errorCode: string | null = null;
  const supabase = await createStaffClient();
  try {
    const { error } = await supabase.rpc("article_set_breaking", {
      p_article_id: articleId, p_expected_revision: revision, p_breaking: operation === "enable", p_until: until,
    });
    if (error) errorCode = error.code;
  } catch (error) { errorCode = queryErrorCode(error); }
  if (errorCode) {
    console.error("article breaking update failed", { code: errorCode });
    return await fail(`/newsroom/${articleId}?error=breaking`);
  }
  revalidatePath(adminHref(`/newsroom/${articleId}`));
  revalidatePath(adminHref("/newsroom"));
  refreshPublic("news");
  revalidatePath("/dashboard");
  return await redirect(adminHref(`/newsroom/${articleId}?breaking=1`));
}

/** Replace the topic tags on the article's current version (database caps this at article.review). */
export async function saveArticleTags(formData: FormData): Promise<void> {
  const articleId = text(formData, "articleId", 64);
  const tagsRaw = text(formData, "tags", 600);
  if (!UUID.test(articleId)) return await fail("/newsroom?error=invalid");
  const tags = tagsRaw
    .split(",")
    .map((tag) => tag.trim())
    .filter((tag) => tag.length > 0)
    .slice(0, 12);
  for (const tag of tags) {
    if (tag.length < 2 || tag.length > 40) {
      console.error("article tags rejected", { reason: "tag_length" });
      return await fail(`/newsroom/${articleId}?error=tags`);
    }
  }
  let errorCode: string | null = null;
  const supabase = await createStaffClient();
  try {
    const { error } = await supabase.rpc("article_tags_save", { p_article_id: articleId, p_tags: tags });
    if (error) errorCode = error.code;
  } catch (error) { errorCode = queryErrorCode(error); }
  if (errorCode) {
    console.error("article tags save failed", { code: errorCode });
    return await fail(`/newsroom/${articleId}?error=tags`);
  }
  revalidatePath(adminHref(`/newsroom/${articleId}`));
  refreshPublic("news");
  return await redirect(adminHref(`/newsroom/${articleId}?tags=1`));
}
