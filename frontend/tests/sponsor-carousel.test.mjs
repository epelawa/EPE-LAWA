import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);

function repoFile(relative) {
  const fileUrl = new URL(`../../${relative}`, import.meta.url);
  return readFileSync(fileUrl, "utf8");
}

const slot = repoFile("frontend/apps/main/components/sponsor-slot.tsx");
const carousel = repoFile("frontend/apps/main/components/sponsor-carousel.tsx");
const slotStyles = repoFile("frontend/apps/main/components/sponsor-slot.module.css");

test("sponsor slots are driven by the staff ads line-up, not the dead payment view", () => {
  assert.match(slot, /from\("business_ad_carousel"\)/);
  assert.match(slot, /\.order\("position", \{ ascending: true \}\)/);
  assert.doesNotMatch(slot, /active_business_sponsorships/);
  assert.match(slot, /logoDisplayUrl\(row\.logo_key\)/);
});

test("one selected business renders inline; several render the carousel", () => {
  assert.match(slot, /sponsors\.length > 1 \? \(\s*<SponsorCarousel sponsors=\{sponsors\} compact=\{compact\} radio=\{radio\} \/>/);
  // Turn 5 redesign brief: the /radio variant passes `radio` (description + "Explore business" CTA).
  assert.match(slot, /sponsors\.length === 1 \? \(\s*<SponsorLink sponsor=\{sponsors\[0\]\} radio=\{radio\} \/>/);
  assert.match(slot, /Patronise this local business/);
});

test("the empty state invite survives when staff select nothing", () => {
  assert.match(slot, /Advertise here/);
  assert.match(slot, /Your shop or service, right here\./);
  assert.match(slot, /Advertise with EPE LAWA/);
});

test("the sponsor carousel rotates on its own and stays in the reader's hands", () => {
  assert.match(carousel, /"use client"/);
  assert.match(carousel, /aria-roledescription="carousel"/);
  assert.match(carousel, /INTERVAL_MS = \d+/);
  assert.match(carousel, /prefers-reduced-motion: reduce/);
  assert.match(carousel, /setPaused\(true\)/);
  assert.match(carousel, /touchStart/);
  assert.match(carousel, /tabIndex=\{index === active \? 0 : -1\}/);
  assert.doesNotMatch(carousel, /href=\/advertise/);
  // Owner brief: no switch buttons and no dots — the carousel only auto-slides.
  assert.doesNotMatch(carousel, /Previous business/);
  assert.doesNotMatch(carousel, /Next business/);
  assert.doesNotMatch(carousel, /Show \$\{sponsor\.name\}/);
});

test("every slide stays in the track so the transform can never land on blank space", () => {
  assert.match(carousel, /aria-hidden=\{index !== active\} inert=\{index !== active\}/);
  assert.doesNotMatch(carousel, /[\s>]hidden=\{index !== active\}/);
  assert.doesNotMatch(slotStyles, /overflow-x: auto/);
});

test("carousel slides reuse the sponsorship card, with a track the code must own", () => {
  for (const cls of ["carouselWindow", "carouselTrack", "carouselSlide", "logo", "logoFallback"]) {
    assert.match(slotStyles, new RegExp(`\\.${cls}\\s*\\{`), `.${cls} must exist`);
    assert.match(carousel, new RegExp(`styles\\.${cls}\\b`), `sponsor-carousel.tsx must use .${cls}`);
  }
  for (const gone of ["carouselControls", "carouselArrow", "carouselDots", "carouselDot"]) {
    assert.doesNotMatch(slotStyles, new RegExp(`\\.${gone}\\b`), `.${gone} must be gone`);
    assert.doesNotMatch(carousel, new RegExp(`styles\\.${gone}\\b`), `sponsor-carousel.tsx must not use .${gone}`);
  }
  assert.match(carousel, /translateX\(-\$\{active \* 100\}%\)/);
});

test("reduced-motion only drops the animation; the owned track and swipe handlers stay in charge", () => {
  const reduced = slotStyles.split("@media (prefers-reduced-motion: reduce)").pop() ?? "";
  assert.match(reduced, /\.carouselTrack \{ transition: none !important; \}/);
  assert.doesNotMatch(reduced, /overflow-x: auto/);
  assert.doesNotMatch(reduced, /scroll-snap-type/);
  assert.match(carousel, /onTouchStart=\{\(event\) => \{ touchStart\.current/);
});

test("the homepage renders the staff-driven ads slot with the invitation as fallback", () => {
  const homepage = repoFile("frontend/apps/main/app/page.tsx");
  assert.doesNotMatch(homepage, /AdsSection/);
  assert.doesNotMatch(homepage, /<SponsorPopupPlacement|<SponsorCarousel/);
  assert.match(homepage, /<Suspense fallback=\{<AdvertiseCallout \/>\}><SponsorSlot \/><\/Suspense>/);
  // Ads desk changes refresh "/" at once; the timer is only a backstop (performance task: 60 s -> 300 s).
  assert.match(homepage, /export const revalidate = 300;/);
  assert.match(repoFile("frontend/apps/admin/lib/public-refresh.ts"), /ads: \["\/",/);
});
