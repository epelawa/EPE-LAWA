/**
 * Village Square "This page can't load" after the first visit.
 * Cause: the unread markers were a Set; the offline snapshot is JSON, so the
 * Set came back as {} on the next launch and `unread.data.has()` threw while
 * rendering every row. Retry cleared the snapshot, the page worked once, the
 * snapshot was written again, and it broke again.
 * These tests reproduce it with the real React Query dehydrate/hydrate and
 * prove every layer of the fix.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { NEVER_PERSIST, isPersistableKey, isPlainJson, sanitizeSnapshotQueries } from "../apps/mobile/src/lib/snapshot-core.ts";
import { feedThreads, safePosts, unreadSet } from "../apps/mobile/src/features/community/chat.ts";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const mobile = (p) => readFileSync(`${repoRoot}frontend/apps/mobile/${p}`, "utf8");
// query-core is what @tanstack/react-query re-exports (no React needed).
const fromMobile = createRequire(`${repoRoot}frontend/apps/mobile/package.json`);
const { QueryClient, dehydrate, hydrate } = createRequire(fromMobile.resolve("@tanstack/react-query"))("@tanstack/query-core");

const thread = (id, extra = {}) => ({ id, slug: `t-${id}`, title: `Thread ${id}`, post_count: 3, last_activity_at: "2026-12-01T10:00:00Z", state: "open", is_pinned: false, category_id: null, category_label: null, ...extra });

/** Same steps as the app: dehydrate → JSON on disk → read → hydrate into a fresh cache. */
function relaunch(client, { shouldDehydrateQuery, sanitize }) {
  const disk = JSON.parse(JSON.stringify(dehydrate(client, { shouldDehydrateQuery, shouldDehydrateMutation: () => false })));
  const next = new QueryClient();
  hydrate(next, sanitize ? { mutations: [], queries: sanitizeSnapshotQueries(disk.queries) } : disk);
  return next;
}

function squareCache(unreadValue) {
  const client = new QueryClient();
  client.setQueryData(["square", "feed", null, "active", "", ""], { pages: [[thread("a"), thread("b")]], pageParams: [0] });
  client.setQueryData(["square", "unread", "user-1"], unreadValue);
  return client;
}

test("reproduces the old crash: a Set in the snapshot comes back as {} and .has() throws", () => {
  const oldRule = (q) => q.queryKey[0] === "square" && q.state.status === "success";
  const after = relaunch(squareCache(new Set(["a"])), { shouldDehydrateQuery: oldRule, sanitize: false });
  const restored = after.getQueryData(["square", "unread", "user-1"]);
  assert.deepEqual(restored, {});
  assert.throws(() => restored.has("a"), TypeError, "this TypeError is what showed \"This page can't load\"");
});

test("fixed: personal unread markers are never written and poisoned old snapshots are cleaned on read", () => {
  const newRule = (q) => isPersistableKey(q.queryKey) && q.state.status === "success" && isPlainJson(q.state.data);
  const after = relaunch(squareCache(["a"]), { shouldDehydrateQuery: newRule, sanitize: true });
  assert.equal(after.getQueryData(["square", "unread", "user-1"]), undefined, "unread is fetched fresh, never restored");
  assert.equal(feedThreads(after.getQueryData(["square", "feed", null, "active", "", ""]).pages).length, 2, "the feed itself still works offline");

  // A v1 snapshot already on a phone, holding the broken {} value:
  const poisoned = [
    { queryKey: ["square", "unread", "user-1"], state: { status: "success", data: {} } },
    { queryKey: ["square", "feed"], state: { status: "success", data: { pages: [[thread("a")]], pageParams: [0] } } },
    { queryKey: ["account", "me"], state: { status: "success", data: { email: "x" } } },
    { queryKey: ["home", "latest"], state: { status: "error", data: undefined } },
    null,
    "junk",
  ];
  assert.deepEqual(sanitizeSnapshotQueries(poisoned).map((q) => q.queryKey), [["square", "feed"]]);
  assert.deepEqual(sanitizeSnapshotQueries("not an array"), []);
  assert.ok(NEVER_PERSIST.has("square:unread"));
});

test("only values that survive JSON exactly may be written", () => {
  assert.equal(isPlainJson({ pages: [[thread("a")]], pageParams: [0, 1] }), true);
  assert.equal(isPlainJson([1, "a", null, true, { x: [] }]), true);
  for (const bad of [new Set(["a"]), new Map(), new Date(), { at: new Date() }, [new Set()], { n: Number.NaN }, { f: () => 1 }, undefined]) {
    assert.equal(isPlainJson(bad), false, String(bad));
  }
  let deep = {};
  for (let i = 0; i < 40; i += 1) deep = { deep };
  assert.equal(isPlainJson(deep), false, "absurdly deep data is not written");
});

test("the Square screen tolerates any cache shape: bad rows skipped, repeats dropped, unread from anything", () => {
  assert.deepEqual(feedThreads(undefined), []);
  assert.deepEqual(feedThreads({}), []);
  const rows = feedThreads([[thread("a"), null, { id: 5 }, thread("b")], "junk", [thread("a"), thread("c", { slug: "" })]]);
  assert.deepEqual(rows.map((r) => r.id), ["a", "b"]);
  assert.equal(unreadSet(["a", 3, null]).has("a"), true);
  assert.equal(unreadSet({}).size, 0);
  assert.equal(unreadSet(new Set(["a"])).size, 0);
  assert.equal(unreadSet(undefined).size, 0);
  const author = { name: "Ada", handle: null, verified: false, avatar_key: null };
  const post = (id, extra = {}) => ({ id, author_id: null, body: "hi", created_at: "2026-12-01T10:00:00Z", removed: false, author, reactions: 0, ...extra });
  assert.deepEqual(safePosts([post("1"), post("1"), post("2", { author: null }), post("3", { body: 4 }), {}, post("4")]).map((p) => p.id), ["1", "4"]);
  assert.deepEqual(safePosts({}), []);
});

test("the screens use the safe helpers, row boundaries, and the new snapshot file", () => {
  const square = mobile("app/(tabs)/square/index.tsx");
  assert.match(square, /feedThreads\(feed\.data\?\.pages\)/);
  assert.match(square, /unreadSet\(unread\.data\)/);
  assert.match(square, /<RowBoundary name="square-thread">/);
  assert.doesNotMatch(square, /unread\.data\?\.has/);
  assert.match(mobile("src/features/community/queries.ts"), /fetchUnreadThreadIds\(limit = 60\): Promise<string\[\]>/);
  const thread = mobile("app/thread/[slug].tsx");
  assert.match(thread, /safePosts\(thread\.data\?\.posts\)/);
  assert.match(thread, /<RowBoundary name="thread-post">/);
  assert.doesNotMatch(thread, /detail\.posts/);
  const cache = mobile("src/lib/offline-cache.ts");
  assert.match(cache, /const SNAPSHOT = "offline-cache-v2";/);
  assert.match(cache, /for \(const old of OLD_SNAPSHOTS\) removeJson\(old\);/);
  assert.match(cache, /sanitizeSnapshotQueries/);
  assert.match(cache, /shouldDehydrateQuery: shouldWriteQuery/);
  assert.match(mobile("src/components/ui/row-boundary.tsx"), /getDerivedStateFromError/);
});
