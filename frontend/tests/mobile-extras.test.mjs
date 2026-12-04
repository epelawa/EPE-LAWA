import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { bodyParagraphs, quoteText, speechChunks } from "../apps/mobile/src/features/news/plain-text.ts";
import { addDay, addSearch, daysThisWeek, filterLibrary, lagosDay, rememberPosition, streak } from "../apps/mobile/src/features/library/habits-core.ts";

const mobileRoot = fileURLToPath(new URL("../apps/mobile/", import.meta.url));
const mobile = (p) => readFileSync(mobileRoot + p, "utf8");

const doc = {
  type: "doc",
  content: [
    { type: "heading", content: [{ type: "text", text: "Ojude Oba" }] },
    { type: "paragraph", content: [{ type: "text", text: "Crowds gathered " }, { type: "text", text: "early." }] },
    { type: "image", attrs: { src: "x" } },
    { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Roads closed" }] }] }] },
  ],
};

test("read aloud: plain paragraphs in reading order, sentence-safe chunks", () => {
  assert.deepEqual(bodyParagraphs(doc), ["Ojude Oba", "Crowds gathered early.", "Roads closed"]);
  assert.deepEqual(bodyParagraphs("One.\n\nTwo  lines"), ["One.", "Two lines"]);
  assert.deepEqual(bodyParagraphs(null), []);
  const long = Array.from({ length: 200 }, (_, i) => `Sentence number ${i} is here.`).join(" ");
  const chunks = speechChunks([long], 500);
  assert.ok(chunks.length > 1 && chunks.every((c) => c.length <= 500));
  assert.ok(chunks.every((c) => c.endsWith(".")), "chunks end at sentence boundaries");
});

test("share a quote: trimmed with title and link", () => {
  const text = quoteText("a ".repeat(400), "Title", "https://epelawa.com/news/x", 50);
  assert.ok(text.startsWith("“") && text.includes("…”") && text.endsWith("https://epelawa.com/news/x"));
});

test("habits: positions, streaks, searches and library search", () => {
  let positions = rememberPosition({}, "a", 900, 1);
  assert.equal(positions.a.y, 900);
  positions = rememberPosition(positions, "a", 100, 2);
  assert.equal(positions.a, undefined, "near the top forgets the position");
  for (let i = 0; i < 80; i++) positions = rememberPosition(positions, `s${i}`, 1000, i);
  assert.equal(Object.keys(positions).length, 60);

  const today = "2026-11-26";
  assert.equal(streak(["2026-11-26", "2026-11-25", "2026-11-24", "2026-11-20"], today), 3);
  assert.equal(streak(["2026-11-25", "2026-11-24"], today), 2, "yesterday keeps the streak alive");
  assert.equal(streak(["2026-11-20"], today), 0);
  assert.equal(daysThisWeek(["2026-11-26", "2026-11-21", "2026-11-19"], today), 2);
  assert.deepEqual(addDay(["2026-11-25"], today), ["2026-11-26", "2026-11-25"]);
  assert.match(lagosDay(Date.UTC(2026, 10, 26, 23, 30)), /^2026-11-27$/, "Lagos is UTC+1");

  let searches = addSearch([], "Epe market");
  searches = addSearch(searches, "epe MARKET");
  assert.deepEqual(searches, ["epe MARKET"]);
  assert.deepEqual(addSearch(searches, "x"), searches);

  const items = [{ title: "Ìtàn Ilú Mi launches", summary: null, category_label: "Culture" }, { title: "Road works", summary: "Lagos road", category_label: "News" }];
  assert.equal(filterLibrary(items, "itan").length, 1);
  assert.equal(filterLibrary(items, "lagos road").length, 1);
  assert.equal(filterLibrary(items, "").length, 2);
});

test("extras are wired into the screens", () => {
  const article = mobile("app/article/[slug].tsx");
  assert.match(article, /useReadAloud\(\)/);
  assert.match(article, /Continue where you left off/);
  assert.match(article, /onQuote=\{shareQuote\}/);
  assert.ok(existsSync(mobileRoot + "app/emergency.tsx"));
  assert.match(mobile("app/emergency.tsx"), /tel:\$\{number\}/);
  // Data Saver shrinks pictures (our resizer) instead of hiding them.
  assert.match(mobile("src/components/ui/cover-image.tsx"), /savedImageUrl\(uri, thumb, saver\)/);
  const account = mobile("app/account.tsx");
  assert.match(account, /Data saver/);
  assert.match(account, /clearOfflineData\(queryClient\)/);
  assert.match(account, /reading streak/);
  assert.match(mobile("app/(tabs)/news/index.tsx"), /Recent searches/);
  assert.match(mobile("app/saved.tsx"), /filterLibrary\(all, find\)/);
  assert.match(mobile("app/(tabs)/home/index.tsx"), /<WhatsNew \/>/);
});

test("Play launch: AI answers can be flagged in-app, Google members can delete their account, and the public deletion page is listed", () => {
  const mapAi = mobile("app/map-ai/index.tsx");
  assert.match(mapAi, /accessibilityLabel="Report answer"/);
  const client = mobile("src/features/map-ai/client.ts");
  assert.match(client, /siteRequest<[^>]+>\("\/api\/map\/corrections"/);
  const removal = mobile("app/security/delete-account.tsx");
  assert.match(removal, /needsPassword = accountHasPassword\(session\)/);
  const site = fileURLToPath(new URL("../apps/main/", import.meta.url));
  assert.ok(existsSync(site + "app/delete-account/page.tsx"));
  assert.match(readFileSync(site + "app/api/auth/mobile/route.ts", "utf8"), /REAUTH_WINDOW_MS/);
  assert.match(readFileSync(site + "app/privacy/page.tsx", "utf8"), /href="\/delete-account"/);
  const manifest = JSON.parse(mobile("app.json")).expo;
  for (const blocked of ["android.permission.READ_MEDIA_IMAGES", "com.google.android.gms.permission.AD_ID"]) assert.ok(manifest.android.blockedPermissions.includes(blocked), blocked);
});
