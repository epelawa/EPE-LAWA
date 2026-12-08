import { readFileSync, existsSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

const mobileUrl = (p) => new URL(`../apps/mobile/${p}`, import.meta.url);
const mobile = (p) => readFileSync(mobileUrl(p), "utf8");
const pkg = JSON.parse(mobile("package.json"));
const appJson = JSON.parse(mobile("app.json"));

test("the mobile entry is expo-router, not the screen-free scaffold", () => {
  assert.equal(pkg.main, "index.ts");
  // The custom entry only settles the colour mode, then hands over to expo-router.
  assert.match(mobile("index.ts"), /import "\.\/src\/theme\/boot";\nimport "expo-router\/entry";/);
  assert.equal(existsSync(new URL("../apps/mobile/App.tsx", import.meta.url)), false);
  assert.ok(mobile("app/_layout.tsx").includes("QueryClientProvider"));
});

test("deep links stay on the reserved epelawa scheme", () => {
  assert.equal(appJson.expo.scheme, "epelawa");
  assert.equal(appJson.expo.name, "EPE LAWA");
});

test("the design tokens carry the approved brand palette", () => {
  const tokens = mobile("src/theme/tokens.ts");
  // The locked website palette (midnight/navy/cobalt/ice-blue/cloud) — the
  // same hexes as frontend/apps/main/app/globals.css. No forest green.
  for (const hex of ["#0A1023", "#17264A", "#477FE0", "#A7C5F5", "#F1F4FA"]) {
    assert.ok(tokens.includes(hex), `missing ${hex}`);
  }
  for (const retired of ["#123B2B", "#E8E3D7", "#FAF9F5", "#262B28"]) {
    assert.ok(!tokens.includes(retired), `retired brand hex ${retired} is back`);
  }
});

test("the Supabase client uses only public config and the device keystore", () => {
  const client = mobile("src/lib/supabase.ts");
  assert.ok(client.includes("EXPO_PUBLIC_SUPABASE_URL"));
  assert.ok(client.includes("EXPO_PUBLIC_SUPABASE_ANON_KEY"));
  assert.ok(client.includes("SecureStore"));
  assert.ok(!/SUPABASE_SERVICE_ROLE|service_role/.test(client));
  assert.ok(!/https:\/\/[a-z0-9]+\.supabase\.(co|in)/.test(client), "no hardcoded project URL");
});

test("navigation keeps the five approved bottom tabs", () => {
  const tabs = mobile("app/(tabs)/_layout.tsx");
  for (const tab of ['"home"', '"news"', '"square"', '"discover"', '"radio"']) {
    assert.ok(tabs.includes(tab), `missing tab ${tab}`);
  }
});

test("deep-link routing validates an allowlist instead of trusting raw links", () => {
  const links = mobile("src/lib/deep-links.ts");
  assert.ok(links.includes("DEEP_LINK_ROUTES"));
  assert.match(links, /\^\[a-z0-9-\]\{1,120\}\$/i);
  assert.ok(!links.includes("eval("));
});

test("no fabricated radio streams or secrets in the mobile source", () => {
  const supabase = mobile("src/lib/supabase.ts");
  assert.ok(!/zeno\.fm|voltsradio|elektranbroadcast/.test(supabase), "streams live in Stage 5 from verified sources only");
  for (const file of ["app/_layout.tsx", "src/stores/auth.ts", "src/lib/supabase.ts"]) {
    assert.ok(!/(API_KEY|SECRET|TOKEN)\s*=\s*["'][A-Za-z0-9]/.test(mobile(file)), `secret-looking literal in ${file}`);
  }
});

test("the app root route forwards cold starts to Home (no unmatched-route screen)", () => {
  const root = mobile("app/index.tsx");
  assert.match(root, /Redirect href="\/\(tabs\)\/home"/);
});

test("unknown deep links land on a branded not-found screen", () => {
  const nf = mobile("app/+not-found.tsx");
  assert.ok(nf.includes("Page not found"));
  assert.ok(nf.includes('router.replace("/(tabs)/home")'));
});

test("brand assets exist and app.json wires icon, splash and adaptive icon", () => {
  const appJson = JSON.parse(mobile("app.json"));
  assert.equal(appJson.expo.icon, "./assets/icon.png");
  assert.ok(!("splash" in appJson.expo), "expo.splash is not valid in SDK 58; use the expo-splash-screen plugin");
  const splashPlugin = appJson.expo.plugins.find(
    (plugin) => plugin === "expo-splash-screen" || plugin[0] === "expo-splash-screen"
  );
  assert.ok(splashPlugin, "expo-splash-screen plugin must be configured");
  const splashConfig = Array.isArray(splashPlugin) ? splashPlugin[1] : {};
  assert.equal(splashConfig.image, "./assets/splash-icon.png");
  assert.equal(splashConfig.backgroundColor, "#FAF9F5", "white system splash, the same white as the app icon");
  assert.equal(splashConfig.dark?.backgroundColor, "#FAF9F5", "same white when the phone is in dark mode");
  assert.equal(appJson.expo.android.adaptiveIcon.foregroundImage, "./assets/adaptive-icon.png");
  assert.equal(appJson.expo.android.adaptiveIcon.backgroundColor, "#FAF9F5", "white icon background, like the icon artwork");
  for (const file of ["assets/icon.png", "assets/adaptive-icon.png", "assets/splash-icon.png"]) {
    const stat = statSync(fileURLToPath(mobileUrl(file)));
    assert.ok(stat.size > 10_000, `${file} looks empty`);
  }
});
