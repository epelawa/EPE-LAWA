import { readFileSync, existsSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

const mobile = (p) => readFileSync(new URL(`../apps/mobile/${p}`, import.meta.url), "utf8");
const pkg = JSON.parse(mobile("package.json"));
const appJson = JSON.parse(mobile("app.json"));

test("the mobile entry is expo-router, not the screen-free scaffold", () => {
  assert.equal(pkg.main, "expo-router/entry");
  assert.equal(existsSync(new URL("../apps/mobile/App.tsx", import.meta.url)), false);
  assert.ok(mobile("app/_layout.tsx").includes("QueryClientProvider"));
});

test("deep links stay on the reserved epelawa scheme", () => {
  assert.equal(appJson.expo.scheme, "epelawa");
  assert.equal(appJson.expo.name, "EPE LAWA");
});

test("the design tokens carry the approved brand palette", () => {
  const tokens = mobile("src/theme/tokens.ts");
  for (const hex of ["#123B2B", "#E8E3D7", "#FAF9F5", "#262B28"]) {
    assert.ok(tokens.includes(hex), `missing ${hex}`);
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
