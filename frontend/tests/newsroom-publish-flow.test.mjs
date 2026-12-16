import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

const [actions, createPage, editPage, adminLayout, publicAdminLayout, listing, newsroomListing, article, schema, liveSchema, homeData] = await Promise.all([
  read("frontend/apps/admin/lib/actions.ts"),
  read("frontend/apps/admin/app/(protected)/newsroom/new/page.tsx"),
  read("frontend/apps/admin/app/(protected)/newsroom/[id]/page.tsx"),
  read("frontend/apps/admin/app/(protected)/layout.tsx"),
  read("frontend/apps/main/app/admin/(protected)/layout.tsx"),
  read("frontend/apps/main/app/news/page.tsx"),
  read("frontend/apps/admin/app/(protected)/newsroom/page.tsx"),
  read("frontend/apps/main/app/news/[slug]/page.tsx"),
  read("backend/supabase/migrations/20261107195000_direct_article_publish_verified_staff.sql"),
  read("backend/supabase/migrations/20261114235700_newsroom_authoring_live_schema.sql"),
  read("frontend/apps/main/lib/home-data.ts"),
]);

test("authorized newsroom create and edit use guarded database transitions, not direct table writes", () => {
  assert.match(createPage, /rpc\("has_capability", \{ p_capability: "article\.create" \}\)/);
  assert.match(createPage, /article\.create/);
  assert.match(actions, /supabase\.rpc\("article_create_with_cover"/);
  assert.match(actions, /supabase\.rpc\("article_draft_update_with_cover"/);
  assert.match(actions, /supabase\.rpc\("article_revise_with_cover"/);
  assert.match(editPage, /name="revision"/);
  assert.match(editPage, /action=\{editablePrivateVersion \? saveDraft : reviseArticle\}/);
  assert.doesNotMatch(actions, /\.from\("articles"\)\.(insert|update|upsert|delete)/);
});

test("direct publish is capability- and revision-checked server-side, and revalidates public routes", () => {
  assert.match(editPage, /article\.publish/);
  assert.match(editPage, /No second reviewer is required/);
  assert.match(editPage, /name="revision"/);
  assert.match(actions, /rpcName: "article_publish" \| "article_unpublish"/);
  assert.match(actions, /p_expected_revision: revision/);
  // refreshPublic("news") marks the homepage, the news list and every story page stale (lib/public-refresh.ts).
  assert.match(actions, /refreshPublic\("news"\)/);
  assert.match(schema, /perform public\.require_capability\('article\.publish'\)/);
  assert.match(schema, /p_expected_revision/);
  assert.match(schema, /'publication_mode',\s*v_publication_mode/);
});

test("saving publishes straight away; the public list and article resolve only published_articles", async () => {
  assert.match(createPage, /<NewsArticleComposer/);
  assert.match(await read("frontend/apps/admin/components/news-article-composer.tsx"), /Publishing puts your story on the public site straight away/);
  assert.match(editPage, /Saving publishes immediately/);
  assert.match(listing, /from\("published_articles"\)/);
  assert.match(listing, /newsArticlePath\(article\.slug\)/);
  assert.doesNotMatch(listing, /from\("articles"\)/);
  assert.match(article, /\.from\("published_articles"\)/);
  assert.match(article, /\.eq\("slug", slug\)/);
  assert.match(article, /if \(!data\) return \{ status: "missing" \}/);
  assert.doesNotMatch(article, /service_role|SUPABASE_SERVICE/);
  assert.match(article, />By&nbsp;\{article\.author_slug/);
  assert.match(article, /article\.author_name/);
});

test("public News selects only columns verified on published_articles", () => {
  const verifiedColumns = new Set([
    "id", "slug", "published_at", "is_breaking", "breaking_until", "title", "summary", "body",
    "seo_title", "seo_description", "cover_url", "cover_alt", "cover_credit", "cover_caption",
    "author_name", "author_slug", "category_slug", "category_label", "tags",
    // The published version's original-report link (20270205092000, schema-tested).
    "source_url",
  ]);
  const selections = [...listing.matchAll(/\.from\("published_articles"\)\s*\.select\("([^"]+)"\)/g),
    ...article.matchAll(/\.from\("published_articles"\)\s*\.select\("([^"]+)"\)/g),
    ...homeData.matchAll(/\.from\("published_articles"\)\s*\.select\("([^"]+)"\)/g)];
  assert.ok(selections.length >= 4, "expected index, article metadata, related-story and homepage queries");
  for (const [, selection] of selections) {
    for (const column of selection.split(",")) assert.ok(verifiedColumns.has(column), `unsupported published_articles column: ${column}`);
  }
  assert.match(article, /article\.tags\?\.length/);
});

test("all admin newsroom routes remain behind server-side protected layouts", () => {
  assert.match(adminLayout, /AdminAccessGuard/);
  assert.match(adminLayout, /loginPath="\/login"/);
  assert.match(publicAdminLayout, /AdminAccessGuard/);
});

test("live-schema Newsroom repair is forward-only, authenticated-only, and does not depend on articles.state", () => {
  const executableSql = liveSchema.replace(/^\s*--.*$/gm, "");
  assert.doesNotMatch(executableSql, /\b(drop|truncate|delete)\b/i);
  assert.doesNotMatch(executableSql, /\bcall\s+public\.(require_capability|audit_event)\b/i);
  assert.doesNotMatch(executableSql, /public\.articles\s+set\s+[^;]*\bstate\b/i);
  assert.match(executableSql, /create or replace function public\.article_publish[\s\S]*?security definer[\s\S]*?set search_path = ''/i);
  assert.match(executableSql, /revoke all on function public\.article_publish\(uuid, bigint\) from public, anon/i);
  assert.match(executableSql, /grant execute on function public\.article_publish\(uuid, bigint\) to authenticated/i);
  assert.match(executableSql, /set state = 'approved'/i);
  assert.match(executableSql, /if v_state is null or v_state not in \('draft', 'review'\)/i);
});

test("Newsroom reports public state from the published-version pointer and distinguishes query errors from missing articles", () => {
  assert.match(editPage, /const displayState = currentVersionIsPublic \? "published" : version\.state/);
  assert.match(newsroomListing, /state === "published"\) query = query\.not\("published_version_id", "is", null\)/);
  assert.match(newsroomListing, /const currentVersionIsPublic = Boolean\(article\.current_version_id && article\.published_version_id === article\.current_version_id\)/);
  assert.match(editPage, /query\.published[\s\S]*?is live on the public site/);
  assert.match(editPage, /query\.created[\s\S]*?not public yet[\s\S]*?Publish now/);
  assert.match(editPage, /if \(articleResult\.error\) \{[\s\S]*?role="alert"/);
  assert.match(editPage, /if \(!articleResult\.data\) notFound\(\)/);
  assert.doesNotMatch(editPage, /articleResult\.error\s*\|\|\s*!articleResult\.data/);
});

test("admin current-version joins use stable column hints rather than deployment-specific FK names", async () => {
  const [list, editor] = await Promise.all([
    read("frontend/apps/admin/app/(protected)/newsroom/page.tsx"),
    read("frontend/apps/admin/app/(protected)/newsroom/[id]/page.tsx"),
  ]);
  assert.match(list, /current_version:current_version_id!inner/);
  assert.match(list, /current_version:current_version_id"/);
  assert.match(editor, /current_version:article_versions!current_version_id\s*\(/);
  for (const source of [list, editor]) {
    assert.doesNotMatch(source, /articles_current_version(?:_fkey|_id_fkey)/);
  }
});

test("the read-only revision history block is gone and saves publish in one step", async () => {
  const editor = await read("frontend/apps/admin/app/(protected)/newsroom/[id]/page.tsx");
  const composer = await read("frontend/apps/admin/components/news-article-composer.tsx");
  assert.doesNotMatch(editor, /Revision history|Protected history/);
  assert.doesNotMatch(editor, /from\("audit_events"\)/);
  assert.doesNotMatch(editor, /Save private draft|Create private correction draft/);
  assert.match(editor, /Save & publish|Save correction & publish/);
  assert.doesNotMatch(composer, /Save article<\/button>/);
  assert.match(composer, /Publish article/);
});

test("create, draft-save and revise actions chain the article_publish RPC after saving", () => {
  assert.match(actions, /async function autoPublishArticle/);
  const publishChains = (actions.match(/autoPublishArticle\(supabase/g) ?? []).length;
  assert.ok(publishChains >= 4, `expected publish-after-save in create/save/revise plus feedback variants, got ${publishChains}`);
  assert.match(actions, /outcome: "published"/);
  assert.match(actions, /refreshPublic\("news"\)/);
});

test("breaking controls use published pointers and guarded revision RPC with bounded durations", async () => {
  const migration = await read("backend/supabase/migrations/20261118060000_restore_article_set_breaking.sql");
  assert.match(editPage, /hasPublishedVersion \? <Panel>[\s\S]*?title="Breaking news"/);
  assert.match(editPage, /canPublish \? <div className="ui-stack">/);
  assert.match(editPage, /action=\{setArticleBreaking\}/);
  assert.match(actions, /\["1", "6", "24", "48"\]\.includes\(duration\)/);
  assert.match(actions, /supabase\.rpc\("article_set_breaking"/);
  assert.match(actions, /p_expected_revision: revision, p_breaking:/);
  assert.match(migration, /require_capability\('article\.publish'\)/);
  assert.match(migration, /v_revision is distinct from p_expected_revision/);
  assert.match(migration, /v_published is null/);
  assert.match(migration, /audit_event\('staff', 'article\.set_breaking'/);
});
