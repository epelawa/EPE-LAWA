import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildQuote,
  cleanSearch,
  daySeparatorLabel,
  isHot,
  mergePost,
  pollPercents,
  segmentBody,
  splitQuote,
  withDaySeparators,
} from "../apps/mobile/src/features/community/chat.ts";

const mobileRoot = fileURLToPath(new URL("../apps/mobile/", import.meta.url));
const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const mobile = (p) => readFileSync(mobileRoot + p, "utf8");

const post = (id, author, at, body = "hi") => ({ id, author_id: author, body, created_at: at, removed: false, author: { name: author, handle: null, verified: false, avatar_key: null }, reactions: 0 });

test("day separators and same-author grouping", () => {
  const now = new Date("2026-11-26T12:00:00Z");
  assert.equal(daySeparatorLabel("2026-11-26T08:00:00Z", now), "Today");
  assert.equal(daySeparatorLabel("2026-11-25T08:00:00Z", now), "Yesterday");
  const items = withDaySeparators([post("a", "u1", "2026-11-25T08:00:00Z"), post("b", "u1", "2026-11-25T08:02:00Z"), post("c", "u2", "2026-11-26T09:00:00Z")], now);
  assert.deepEqual(items.map((i) => i.kind), ["day", "post", "post", "day", "post"]);
  assert.equal(items[2].grouped, true);
  assert.equal(items[4].grouped, false);
});

test("quote replies round-trip and stay short", () => {
  const q = buildQuote("Ada", "x".repeat(300));
  assert.ok(q.startsWith("> Ada: "));
  assert.ok(q.length < 160);
  const { quote, text } = splitQuote(`${q}Thanks!`);
  assert.match(quote, /^Ada: x+…$/);
  assert.equal(text, "Thanks!");
  assert.deepEqual(splitQuote("plain"), { quote: null, text: "plain" });
});

test("links and @mentions become segments; emails are not mentions", () => {
  const segs = segmentBody("See https://epelawa.com/forum. Ask @mama_tunde or ade@example.com");
  assert.deepEqual(
    segs.filter((s) => s.type !== "text").map((s) => [s.type, s.value]),
    [
      ["link", "https://epelawa.com/forum"],
      ["mention", "@mama_tunde"],
    ],
  );
  assert.ok(!segmentBody("javascript:alert(1)").some((s) => s.type === "link"));
});

test("hot detection, live merge de-duplication, search cleaning and poll maths", () => {
  const now = Date.parse("2026-11-26T12:00:00Z");
  assert.equal(isHot({ post_count: 7, last_activity_at: "2026-11-26T11:30:00Z" }, now), true);
  assert.equal(isHot({ post_count: 7, last_activity_at: "2026-11-26T06:00:00Z" }, now), false);
  const list = [post("a", "u", "2026-11-26T10:00:00Z")];
  assert.equal(mergePost(list, list[0]), list);
  assert.deepEqual(mergePost(list, post("b", "u", "2026-11-26T09:00:00Z")).map((p) => p.id), ["b", "a"]);
  assert.equal(cleanSearch(" 100%_market,(epe)* "), "100 market epe");
  assert.deepEqual(pollPercents([1, 1, 1]).reduce((a, b) => a + b, 0), 100);
  assert.deepEqual(pollPercents([0, 0]), [0, 0]);
});

test("live chat uses database broadcast (ids only) — no polling", () => {
  const live = mobile("src/features/community/live.ts");
  assert.match(live, /forum-thread:\$\{threadId\}/);
  assert.match(live, /"square-feed"/);
  assert.match(live, /fetchPostById\(postId\)/);
  assert.match(live, /presence/);
  assert.ok(!/setInterval|refetchInterval/.test(live));
  const sql = readFileSync(repoRoot + "backend/supabase/migrations/20261215090000_forum_live_broadcast.sql", "utf8");
  assert.match(sql, /'forum-thread:' \|\| new\.thread_id::text/);
  assert.match(sql, /new\.state = 'visible'/);
  assert.ok(!/new\.body/.test(sql), "message text must never be broadcast");
});

test("thread screen: polls, unread, quotes, copy, share, saved, drafts, optimistic send", () => {
  const thread = mobile("app/thread/[slug].tsx");
  for (const needle of ["fetchPoll", "voteInPoll", "markThreadRead", "buildQuote", "Clipboard.setStringAsync", "openShare", "toggleSaved", "setDraftFor", "Not sent · tap to retry", "here now", "new messages", "withDaySeparators", "segmentBody", "Sign in to join the conversation", 'state === "open"', "reportPost"]) {
    assert.ok(thread.includes(needle), `thread missing ${needle}`);
  }
  const queries = mobile("src/features/community/queries.ts");
  assert.match(queries, /rpc\("forum_vote"/);
  assert.match(queries, /rpc\("forum_unread_threads"/);
  assert.match(queries, /rpc\("forum_thread_read_mark"/);
  assert.match(queries, /p_poll_question/);
});

test("square list: search, sort, saved filter, unread dots and live pill", () => {
  const square = mobile("app/(tabs)/square/index.tsx");
  for (const needle of ["SQUARE_SORTS", "Search discussions", "savedOnly", "fetchUnreadThreadIds", "useSquareActivity", "No saved discussions yet", "No discussions match"]) {
    assert.ok(square.includes(needle), `square missing ${needle}`);
  }
  assert.match(mobile("app/new-thread.tsx"), /Add a poll/);
});

test("Add your business: floating button, full form, device logo, website action", () => {
  assert.ok(existsSync(mobileRoot + "app/business/submit.tsx"));
  const discover = mobile("app/(tabs)/discover/index.tsx");
  assert.match(discover, /segment === "businesses" \? <Fab/);
  assert.match(discover, /\/business\/submit/);
  const screen = mobile("app/business/submit.tsx");
  for (const needle of ["launchImageLibraryAsync", "launchCameraAsync", "Opening hours", "Your email *", "Submit for review", "ErrorBoundary"]) assert.ok(screen.includes(needle), `submit missing ${needle}`);
  const api = mobile("src/features/discover/submit.ts");
  assert.match(api, /\/api\/mobile\/business\/submit/);
  assert.match(api, /manipulateAsync/);
  const route = readFileSync(repoRoot + "frontend/apps/main/app/api/mobile/business/submit/route.ts", "utf8");
  assert.match(route, /submitBusiness/);
  assert.match(route, /app_access_token/);
});

test("Continue reading lives at the bottom of Saved, never on the home page", () => {
  assert.ok(!/Continue reading/.test(mobile("app/(tabs)/home/index.tsx")));
  const saved = mobile("app/saved.tsx");
  assert.match(saved, /ListFooterComponent=\{[\s\S]*Continue reading/);
});
