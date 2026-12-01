import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

const mobileRoot = fileURLToPath(new URL("../apps/mobile/", import.meta.url));
const mobile = (p) => readFileSync(mobileRoot + p, "utf8");

test("home queries read only the same public sources the website reads", () => {
  const queries = mobile("src/features/home/queries.ts");
  for (const source of ["published_articles", "published_article_engagement", "forum_threads", "forum_categories", "published_businesses", "published_people"]) {
    assert.ok(queries.includes(`"${source}"`), `missing public source ${source}`);
  }
  assert.ok(!/from\("(articles|businesses|people|threads)"\)/.test(queries), "must not read non-public tables directly");
  assert.ok(!/SUPABASE_SERVICE_ROLE|service_role/.test(queries));
});

test("trending is grounded in real view counts, never fabricated", () => {
  const queries = mobile("src/features/home/queries.ts");
  const trendingFn = queries.slice(queries.indexOf("fetchHomeTrending"), queries.indexOf("fetchSquarePreview"));
  assert.match(trendingFn, /published_article_engagement/);
  assert.match(trendingFn, /\.gt\("view_count", 0\)/);
  assert.match(trendingFn, /\.in\("id", ids\)/);
});

test("the Village Square preview uses the website's public-thread filters", () => {
  const queries = mobile("src/features/home/queries.ts");
  const squareFn = queries.slice(queries.indexOf("fetchSquarePreview"), queries.indexOf("fetchFeaturedBusinesses"));
  assert.match(squareFn, /\.in\("state", \["open", "locked"\]\)/);
  assert.match(squareFn, /\.is\("deleted_at", null\)/);
  assert.match(squareFn, /last_activity_at/);
});

test("businesses are verified-first and people come from the editorial directory", () => {
  const queries = mobile("src/features/home/queries.ts");
  assert.match(queries, /\.order\("is_verified", \{ ascending: false \}\)/);
  assert.match(queries, /\.order\("full_name", \{ ascending: true \}\)/);
});

test("every home section degrades independently and honestly", () => {
  const screen = mobile("app/(tabs)/home/index.tsx");
  for (const key of ["home", "latest", "trending", "square", "businesses", "people"]) {
    assert.ok(screen.includes(`"${key}"`), `missing query key ${key}`);
  }
  // Section component owns per-section loading, error and empty states
  assert.match(screen, /state\.isPending \? <SkeletonRow/);
  assert.match(screen, /state\.isError \? \(?\s*\n?\s*<ErrorState/);
  assert.match(screen, /<EmptyState title="Nothing here yet" \/>/);
  // Pull-to-refresh re-fetches every section
  assert.match(screen, /<RefreshControl/);
  assert.match(screen, /refetchQueries\(\{ queryKey: \["home",/);
});

test("media helpers never guess an image URL", () => {
  const media = mobile("src/lib/media.ts");
  assert.match(media, /\^https:\\\/\\\//i);
  assert.match(media, /publicMediaUrl/);
  // A missing base or non-https base yields null
  assert.match(media, /return null/);
});

test("the dashboard ships the master-prompt sections without demo data", () => {
  const screen = mobile("app/(tabs)/home/index.tsx");
  for (const label of ["Latest stories", "Trending now", "Village Square", "Featured businesses", "Who is who", "EPE LAWA Radio", "Map AI"]) {
    assert.ok(screen.includes(label), `missing home section ${label}`);
  }
  assert.ok(!/lorem|placeholder|demo article|sample post/i.test(screen), "no demo content");
});

test("queries and media helper files exist on disk", () => {
  for (const p of ["src/features/home/queries.ts", "src/features/home/types.ts", "src/lib/media.ts"]) {
    assert.ok(existsSync(mobileRoot + p), `missing file ${p}`);
  }
});
