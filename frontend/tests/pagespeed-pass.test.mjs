import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../apps/main/${path}`, import.meta.url), "utf8");

test("Cloudflare Turnstile and the human check are gone from the code base (owner, turn 32)", () => {
  for (const path of ["lib/turnstile.ts", "lib/turnstile-actions.ts", "lib/human-check.ts", "components/human-check.tsx", "components/turnstile-field.tsx", "app/api/human-check/route.ts", "app/api/health/turnstile/route.ts"]) {
    assert.equal(existsSync(new URL(`../apps/main/${path}`, import.meta.url)), false, path);
  }
  assert.equal(existsSync(new URL("../apps/admin/app/api/human-check/route.ts", import.meta.url)), false);
  assert.doesNotMatch(read("lib/csp.ts"), /challenges\.cloudflare\.com|TURNSTILE/);
  assert.doesNotMatch(readFileSync(new URL("../apps/admin/lib/csp.ts", import.meta.url), "utf8"), /challenges\.cloudflare\.com|TURNSTILE/);
  assert.doesNotMatch(readFileSync(new URL("../../.env.example", import.meta.url), "utf8"), /TURNSTILE/);
});

test("decorative motion waits for the first interaction, so the first view is complete when it paints", () => {
  const helper = read("lib/first-interaction.ts");
  assert.match(helper, /"pointerdown", "keydown", "scroll", "wheel", "touchstart"/);
  assert.match(helper, /passive: true/);
  const hero = read("components/hero-carousel.tsx");
  assert.match(hero, /useEffect\(\(\) => afterFirstInteraction\(\(\) => setArmed\(true\)\), \[\]\);/);
  assert.equal((hero.match(/if \(!armed \|\| loadedIndex !== index/g) ?? []).length, 2, "rotation and next-photo prefetch both wait");
  const sponsors = read("components/sponsor-carousel.tsx");
  assert.match(sponsors, /if \(!armed \|\| count < 2 \|\| paused\) return;/);
  const support = read("components/floating-support.tsx");
  assert.match(support, /afterFirstInteraction\(\(\)=>schedule\(BUBBLE_FIRST_MS\)\)/);
  const bubble = readFileSync(new URL("../apps/main/components/floating-support.module.css", import.meta.url), "utf8");
  assert.doesNotMatch(bubble, /visibility/, "the bubble animates only opacity and transform (compositor-only)");
});

test("the LCP hero photo is preloaded with the same srcset and has a phone-sized variant", () => {
  const hero = read("components/hero-carousel.tsx");
  assert.match(hero, /preload\(first\.avif\.large\.src, \{ as: "image", type: "image\/avif", imageSrcSet: responsiveSrcSet\(first\.avif\), imageSizes: IMAGE_SIZES, fetchPriority: "high" \}\)/);
  const slides = JSON.parse(read("lib/hero-images.json"));
  assert.equal(slides[0].avif.medium.width, 960);
  for (const variant of [slides[0].avif.medium, slides[0].webp.medium]) {
    assert.ok(existsSync(new URL(`../apps/main/public${variant.src}`, import.meta.url)), variant.src);
  }
});

test("page weight and accessibility fixes from the PageSpeed report", () => {
  assert.match(read("next.config.ts"), /inlineCss: true/);
  assert.match(read("components/brand.tsx"), /src="\/brand-mark-128\.webp"/);
  assert.ok(existsSync(new URL("../apps/main/public/brand-mark-128.webp", import.meta.url)));
  const layout = read("app/layout.tsx");
  assert.match(layout, /rel="dns-prefetch" href=\{publicOrigin\(process\.env\.NEXT_PUBLIC_SUPABASE_URL\)/);
  assert.doesNotMatch(layout, /rel="preconnect" href=\{publicOrigin\(process\.env\.NEXT_PUBLIC_SUPABASE_URL\)/);
  assert.match(read("app/page.tsx"), /className="home-story-read" href=\{storyHref\} aria-label=\{`\$\{t\(lang, "home\.story\.read"\)\}: \$\{story\.title\}`\}/);
});
