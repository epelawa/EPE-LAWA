import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../apps/main/${path}`, import.meta.url), "utf8");

test("legacy site-wide human checks stay removed; spam verification is confined to public intake", () => {
  for (const path of ["lib/turnstile.ts", "lib/turnstile-actions.ts", "lib/human-check.ts", "components/human-check.tsx", "components/turnstile-field.tsx", "app/api/human-check/route.ts", "app/api/health/turnstile/route.ts"]) {
    assert.equal(existsSync(new URL(`../apps/main/${path}`, import.meta.url)), false, path);
  }
  assert.equal(existsSync(new URL("../apps/admin/app/api/human-check/route.ts", import.meta.url)), false);
  // Exact CSP origin behavior is exercised in csp-form-challenge.test.ts.
  assert.equal(existsSync(new URL("../apps/main/lib/form-challenge.ts", import.meta.url)), true);
  assert.doesNotMatch(read("app/layout.tsx"), /FormChallenge|turnstile/);
  assert.doesNotMatch(readFileSync(new URL("../apps/admin/lib/csp.ts", import.meta.url), "utf8"), /challenges\.cloudflare\.com|TURNSTILE/);
  assert.match(readFileSync(new URL("../../.env.example", import.meta.url), "utf8"), /TURNSTILE_SECRET_KEY/);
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

test("staff Google sign-in starts with one plain-link redirect and gives instant feedback", () => {
  const route = read("app/admin/auth/google/start/route.ts");
  assert.match(route, /export async function GET\(request: NextRequest\)/);
  assert.match(route, /formRateAllowance\("auth_signin", 15\)/, "same shared sign-in budget as before");
  assert.match(route, /response\.cookies\.set\(ADMIN_OAUTH_COOKIE, start\.cookieValue, \{\s*httpOnly: true,\s*secure: true,\s*sameSite: "lax"/);
  assert.match(route, /NextResponse\.redirect\(start\.authorizeUrl, 303\)/);
  assert.match(readFileSync(new URL("../apps/admin/app/auth/google/start/route.ts", import.meta.url), "utf8"), /export \{ GET, dynamic \} from/);
  const button = read("components/admin-google-button.tsx");
  assert.match(button, /href=\{href\}/);
  assert.doesNotMatch(button, /from "next\/link"/, "next/link would prefetch the route and start a flow");
  assert.match(button, /Opening Google…/);
  assert.match(button, /addEventListener\("pageshow", reset\)/);
  for (const form of [read("components/admin-login-form.tsx"), readFileSync(new URL("../apps/admin/app/login/login-form.tsx", import.meta.url), "utf8")]) {
    assert.match(form, /<AdminGoogleButton nextPath=\{nextPath\}/);
    assert.doesNotMatch(form, /startAdminGoogleSignIn/);
  }
  assert.equal(existsSync(new URL("../apps/admin/lib/google-login-actions.ts", import.meta.url)), false);
  const callback = read("app/admin/auth/google/route.ts");
  assert.match(callback, /after\(\(\) => log\(request, "login", result\.email, result\.userId, "Google"\)\)/, "the audit write no longer delays the redirect");
});
