import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

const mobile = (p) => readFileSync(new URL(`../apps/mobile/${p}`, import.meta.url), "utf8");

test("the news feed reads only the public published_articles view", () => {
  const queries = mobile("src/features/news/queries.ts");
  assert.ok(queries.includes('from("published_articles")'));
  assert.ok(!queries.includes('from("articles")') || /select\("published_version_id"\)/.test(queries));
  assert.ok(queries.includes("search_published_news"));
  assert.ok(!/SUPABASE_SERVICE_ROLE|service_role/.test(queries));
});

test("article bodies are pinned to the published revision, never drafts", () => {
  const queries = mobile("src/features/news/queries.ts");
  const bodyFn = queries.slice(queries.indexOf("fetchPublishedArticleBody"));
  assert.match(bodyFn, /select\("published_version_id"\)/);
  assert.match(bodyFn, /\.eq\("id", publishedVersionId\)/);
});

test("the body renderer whitelists editorial nodes and never renders raw HTML", () => {
  const body = mobile("src/features/news/body.tsx");
  for (const kind of ["paragraph", "heading", "blockquote", "bulletList", "orderedList", "image", "horizontalRule"]) {
    assert.ok(body.includes(`"${kind}"`), `missing block type ${kind}`);
  }
  assert.match(body, /protocol === "https:"/);
  assert.ok(!body.includes("dangerouslySetInnerHTML"));
  assert.ok(!/<img|<script/i.test(body));
});

test("shared article links use the canonical website URL", () => {
  const queries = mobile("src/features/news/queries.ts");
  const screen = mobile("app/article/[slug].tsx");
  assert.match(queries, /SITE_ORIGIN = "https:\/\/epelawa\.com"/);
  assert.match(queries, /\/news\/\$\{encodeURIComponent\(slug\)\}/);
  assert.ok(screen.includes("Share.share"));
});

test("the feed paginates and degrades honestly", () => {
  const screen = mobile("app/(tabs)/news/index.tsx");
  assert.ok(screen.includes("FlatList"));
  assert.ok(screen.includes("onEndReached"));
  assert.ok(screen.includes("EmptyState"));
  assert.ok(screen.includes("ErrorState"));
  assert.ok(screen.includes("RefreshControl"));
});
