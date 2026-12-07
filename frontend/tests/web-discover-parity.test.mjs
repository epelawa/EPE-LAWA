// C8 (turn 101): the website directory works like the app's Discover tab —
// Businesses / Who is who switch, the Map AI banner, and the sponsored carousel
// above the list while nothing is filtered.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const directory = read("frontend/apps/main/app/business-directory/page.tsx");
const people = read("frontend/apps/main/app/who-is-who/page.tsx");
const tabs = read("frontend/apps/main/components/discover/discover-tabs.tsx");
const app = read("frontend/apps/mobile/app/(tabs)/discover/index.tsx");

test("both pages carry the same two Discover segments as the app", () => {
  assert.match(app, /key === "businesses" \? "Businesses" : "Who is who"/);
  assert.match(tabs, /<nav[^>]*aria-label="Discover"/);
  assert.match(tabs, /href="\/business-directory"[\s\S]*?Businesses[\s\S]*?href="\/who-is-who"[\s\S]*?Who is who/);
  assert.match(tabs, /aria-current=\{current === "businesses" \? "page" : undefined\}/);
  assert.match(directory, /<DiscoverTabs current="businesses" tone="dark" \/>\s*<h1 id="directory-title">/);
  // Every Who is Who state (loaded, empty, failed) keeps the switch.
  const intros = [...people.matchAll(/<PageIntro title="Who is Who"/g)].length;
  const withTabs = [...people.matchAll(/<DiscoverTabs current="people" \/>\s*<PageIntro title="Who is Who"/g)].length;
  assert.ok(intros >= 2);
  assert.equal(withTabs, intros);
});

test("the Map AI banner and sponsored carousel sit above the list, like the app", () => {
  assert.match(app, /Not sure where something is\?/);
  assert.match(app, /Ask Map AI for routes, fares and nearby places\./);
  assert.match(tabs, /Not sure where something is\?/);
  assert.match(tabs, /Ask Map AI for routes, fares and nearby places\./);
  assert.match(tabs, /href="\/map"/);
  // The app shows the carousel only with no search or category; the website the same (and only on page 1).
  assert.match(app, /segment === "businesses" && !q && !category \? <View style=\{styles\.bleed\}><SponsoredCarousel/);
  assert.match(directory, /<MapAiBanner \/>\s*\{!filtered && query\.page === 1 \? <Suspense fallback=\{<AdvertiseCallout \/>\}><SponsorSlot \/><\/Suspense> : null\}/);
  // Both read the desk's carousel order.
  assert.match(read("frontend/apps/main/components/sponsor-slot.tsx"), /from\("business_ad_carousel"\)[\s\S]*?\.order\("position"/);
});
