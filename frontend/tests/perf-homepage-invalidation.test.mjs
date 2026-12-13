// Performance task review: the homepage regenerates on a 5-minute timer only as a backstop.
// Every staff or owner change to something the homepage shows must mark "/" stale at once.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const { publicPathsFor } = await import("../apps/admin/lib/public-refresh.ts");

test("every area whose content is on the homepage refreshes \"/\"", () => {
  const homepage = read("frontend/apps/main/app/page.tsx");
  const homeData = read("frontend/apps/main/lib/home-data.ts");
  assert.match(homepage, /export const revalidate = 300;/);
  // What the homepage reads (app/page.tsx + lib/home-data.ts) -> the staff area that changes it.
  const shown = [
    ["news", /getLatestStories|getHomeBreakingStories/, homepage], // latest stories, breaking
    ["business", /getHomeBusinesses/, homepage],
    ["events", /from\("events"\)/, homeData],
    ["tourism", /from\("tourism_destinations"\)/, homeData], // "Out and about" places
    ["live", /HomeLivePill|HomeBreakingTicker/, homepage], // live pill, ticker
    ["radio", /home-radio/, homepage],
    ["ads", /<SponsorSlot \/>/, homepage],
  ];
  for (const [area, marker, source] of shown) {
    assert.match(source, marker, `${area} is still on the homepage`);
    assert.ok(publicPathsFor([area]).includes("/"), `${area} changes must refresh the homepage`);
  }
});

test("owners editing a live listing on the website refresh the homepage too", () => {
  const actions = read("frontend/apps/main/app/dashboard/businesses/actions.ts");
  assert.match(actions, /if \(result\.ok\) \{[\s\S]*revalidatePath\("\/business-directory", "layout"\);[\s\S]*revalidatePath\("\/"\);/);
});

test("news publish, unpublish, delete, breaking and tag changes all refresh news (which includes \"/\")", () => {
  const actions = read("frontend/apps/admin/lib/actions.ts");
  assert.ok((actions.match(/refreshPublic\("news"\)/g) ?? []).length >= 7);
  for (const name of ["publishAfterSave", "articleTransition", "publishAllDrafts", "setArticleBreaking", "saveArticleTags"]) {
    assert.match(actions, new RegExp(`function ${name}`), name);
  }
  assert.match(read("frontend/apps/main/lib/ai/runner.ts"), /news: "news"[\s\S]*businesses: "business"[\s\S]*ads: "ads"/, "autopilot publishing refreshes too");
});
