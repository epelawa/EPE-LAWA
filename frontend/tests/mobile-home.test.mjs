import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

const mobileRoot = fileURLToPath(new URL("../apps/mobile/", import.meta.url));
const mobile = (p) => readFileSync(mobileRoot + p, "utf8");

test("home queries read only the same public sources the website reads", () => {
  const queries = mobile("src/features/home/queries.ts");
  for (const source of ["published_articles", "trending_articles", "published_businesses", "published_people"]) {
    assert.ok(queries.includes(`"${source}"`), `missing public source ${source}`);
  }
  assert.ok(!/forum_/.test(queries), "the forum is gone; the Square preview comes from the chat inbox");
  assert.ok(!/from\("(articles|businesses|people|threads)"\)/.test(queries), "must not read non-public tables directly");
  assert.ok(!/SUPABASE_SERVICE_ROLE|service_role/.test(queries));
});

test("trending ranks the latest stories by real views, comments and likes, and refreshes itself", () => {
  const queries = mobile("src/features/home/queries.ts");
  const trendingFn = queries.slice(queries.indexOf("fetchHomeTrending"), queries.indexOf("fetchFeaturedBusinesses"));
  assert.match(trendingFn, /rpc\("trending_articles", \{ p_limit: count \}\)/);
  assert.match(trendingFn, /\.in\("id", ids\)/);
  const screen = mobile("app/(tabs)/home/index.tsx");
  // Data Saver stops the background refresh (less background fetching).
  assert.match(screen, /refetchInterval: saver \? false : 5 \* 60 \* 1000/);
  const migration = readFileSync(new URL("../../backend/supabase/migrations/20261213100000_trending_articles.sql", import.meta.url), "utf8");
  assert.match(migration, /article_views/);
  assert.match(migration, /article_likes/);
  assert.match(migration, /public\.comments/);
  assert.match(migration, /grant execute on function public\.trending_articles\(integer\) to anon, authenticated/);
});

test("the Village Square preview is the member's own chat inbox, live and honest", () => {
  const screen = mobile("app/(tabs)/home/index.tsx");
  assert.match(screen, /const inbox = useInbox\(\);/);
  // Archived and locked chats never show on Home.
  assert.match(screen, /inbox\.rows\.filter\(\(row\) => !row\.archived && !row\.locked\)\.slice\(0, HOME_CHATS_LIMIT\)/);
  assert.match(screen, /<InboxItem key=\{row\.id\}/);
  // Guests, errors, loading and an empty inbox each get their own state.
  assert.match(screen, /!session \? \(\s*<EmptyState icon="chatbubbles-outline" title="Chat with Epe"/);
  assert.match(screen, /inbox\.isError && !inbox\.data \? \(\s*<ErrorState/);
  assert.match(screen, /title="No chats yet"/);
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
  // Each section has its own empty state (title, icon, next step) — never a generic "Nothing here yet".
  assert.match(screen, /<EmptyState title=\{empty\.title\} note=\{empty\.note\} icon=\{empty\.icon\}/);
  assert.doesNotMatch(screen, /Nothing here yet/);
  assert.ok((screen.match(/empty=\{\{ icon: "/g) ?? []).length >= 4, "every home section names its own empty state");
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
