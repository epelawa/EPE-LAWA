import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

const mobile = (p) => readFileSync(new URL(`../apps/mobile/${p}`, import.meta.url), "utf8");
const repo = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("the root layout mounts the branded dialog/share hosts and offline cache (no maintenance screen in the app)", () => {
  const layout = mobile("app/_layout.tsx");
  for (const piece of ["<DialogHost />", "<ShareSheetHost />", "restoreOfflineCache(queryClient, restore.signal)", "persistOfflineCache(queryClient)", "initialMetrics={initialWindowMetrics}", 'animation: "ios_from_right"', '<Stack.Screen name="legal/[page]" />']) {
    assert.ok(layout.includes(piece), `layout is missing ${piece}`);
  }
  assert.ok(!layout.includes("MaintenanceGate"), "maintenance is website-only; the app never shows it");
  const splash = mobile("src/components/ui/animated-splash.tsx");
  assert.ok(!/Animated\.loop/.test(splash), "the launch splash plays once and never loops");
});

test("offline mode keeps only successful public reads, throttled and size-capped", () => {
  const cache = mobile("src/lib/offline-cache.ts");
  assert.ok(cache.includes("PERSISTED_ROOTS"));
  assert.ok(cache.includes('query.state.status === "success"'));
  assert.ok(cache.includes("MAX_BYTES"));
  assert.ok(cache.includes("shouldDehydrateMutation: () => false"));
  assert.ok(!/fetch\(|supabase\(/.test(cache), "the snapshot never talks to the network");
  for (const root of ["account", "auth", "session", "library"]) assert.ok(!cache.includes(`"${root}"`), `${root} must not be persisted`);
  assert.ok(mobile("src/lib/query-client.ts").includes("gcTime: 24 * 60 * 60 * 1000"));
});

test("maintenance is website-only: the app keeps working and users get a push alert", () => {
  assert.throws(() => mobile("src/features/maintenance/maintenance.tsx"));
  // Staff may flip the website's switch from the app (website admin parity), but it only ever pauses the website.
  const settings = mobile("app/admin/settings.tsx");
  assert.ok(settings.includes('run("settings.maintenance"') && settings.includes("Staff pages and the app keep working"), "the app screen only controls the website pause");
  const gate = repo("frontend/apps/main/lib/maintenance.ts");
  assert.ok(gate.includes('headers.get("x-epelawa-app") === "mobile"'), "app API calls skip the website pause");
  assert.ok(repo("frontend/apps/main/proxy.ts").includes("isAppRequest(pathname, request.headers)"));
  const action = repo("frontend/apps/admin/app/(protected)/settings/maintenance-actions.ts");
  assert.ok(action.includes("announceMaintenance") && action.includes('fanoutPush(cronDatabase(), "news"'), "turning maintenance on sends a push alert");
});

test("legal pages render natively from the live website text", async () => {
  const queries = mobile("src/features/legal/queries.ts");
  assert.ok(queries.includes("LEGAL_STALE_MS = 12 * 60 * 60 * 1000"));
  for (const page of ["terms", "privacy", "guidelines", "about"]) assert.ok(queries.includes(`path: "/${page}"`));
  const { parseLegalHtml } = await import("../apps/mobile/src/features/legal/html.ts");
  const html = `<header><p>Menu</p></header><main id="main"><article class="info-content"><h2>Your data</h2><p>We keep <strong>very little</strong> &amp; never sell it. See <a href="/privacy">privacy</a>.</p><script>alert(1)</script><ul><li>One</li><li>Two <a href="javascript:alert(1)">bad</a></li></ul></article></main><footer><p>Footer</p></footer>`;
  const blocks = parseLegalHtml(html);
  assert.deepEqual(blocks.map((block) => block.kind), ["h2", "p", "li", "li"]);
  assert.equal(blocks[1].parts.map((part) => part.text).join(""), "We keep very little & never sell it. See privacy.");
  assert.equal(blocks[1].parts.find((part) => part.text === "privacy").href, "/privacy");
  assert.equal(blocks[1].parts.find((part) => part.text === "very little").strong, true);
  assert.equal(blocks[3].parts.find((part) => part.text === "bad").href, undefined, "unsafe links are dropped");
  assert.ok(!JSON.stringify(blocks).includes("alert(1)"), "scripts and javascript: links never reach the screen");
  assert.ok(!JSON.stringify(blocks).includes("Footer") && !JSON.stringify(blocks).includes("Menu"));
  for (const screen of ["app/account.tsx", "app/auth/sign-in.tsx", "app/auth/sign-up.tsx"]) assert.ok(mobile(screen).includes('router.push("/legal/terms")'), `${screen} opens the in-app terms`);
});

test("news and discover use the search pill with a filter sheet and light, cached requests", () => {
  const news = mobile("app/(tabs)/news/index.tsx");
  const discover = mobile("app/(tabs)/discover/index.tsx");
  for (const screen of [news, discover]) {
    assert.ok(screen.includes("<FilterSheet"));
    assert.ok(screen.includes("onFilterPress="));
    assert.ok(screen.includes("staleTime: 5 * 60 * 1000"));
    assert.ok(/useDebounced\(query\.trim\(\)\.toLowerCase\(\), 400\)/.test(screen));
  }
  const queries = mobile("src/features/news/queries.ts");
  assert.ok(queries.includes("export const NEWS_PERIODS"));
  assert.ok(queries.includes("since.setMinutes(0, 0, 0)"), "period start is rounded so repeat requests share a cache key");
  const bar = mobile("src/components/ui/search-bar.tsx");
  assert.ok(bar.includes('"Search..."') && bar.includes("options-outline"));
});

test("logos, broadcast images and the optional Verified badge are wired", () => {
  assert.ok(mobile("app.json").includes('"mediaBaseUrl": "https://pub-8739f54a4b9c4f21ab49e996ac4314a2.r2.dev"'));
  assert.ok(mobile("src/components/ui/avatar.tsx").includes('contentFit={square ? "contain" : "cover"}'));
  const verified = repo("backend/supabase/migrations/20261213110000_business_verified_optional.sql");
  assert.ok(/p_verify boolean default true/i.test(verified));
  assert.ok(/business_set_verified/.test(verified));
  const push = repo("frontend/apps/main/lib/expo-push-send.ts");
  assert.ok(/image/.test(push));
});
