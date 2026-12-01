import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

const mobileRoot = fileURLToPath(new URL("../apps/mobile/", import.meta.url));
const mainRoot = fileURLToPath(new URL("../apps/main/", import.meta.url));
const mobile = (p) => readFileSync(mobileRoot + p, "utf8");
const main = (p) => readFileSync(mainRoot + p, "utf8");

test("the endpoint sanctions the mobile app without loosening browser CSRF", () => {
  const route = main("app/api/map/assistant/route.ts");
  // Native path: marker header, no cookies, no Sec-Fetch-Site.
  assert.match(route, /x-epelawa-app/);
  assert.match(route, /"cookie"\) === null/);
  assert.match(route, /"sec-fetch-site"\) === null/);
  // Browser path is unchanged.
  assert.match(route, /origin === new URL\(request\.url\)\.origin/);
  assert.match(route, /site === "same-origin"/);
  // The rate limit still applies to every caller.
  assert.match(route, /formRateAllowance\("map_assistant"/);
});

test("the mobile client talks to the website's assistant endpoint and parses NDJSON", () => {
  const client = mobile("src/features/map-ai/client.ts");
  const screen = mobile("app/map-ai/index.tsx");
  assert.match(client, /\/api\/map\/assistant/);
  assert.match(client, /"x-epelawa-app": "mobile"/);
  assert.match(client, /getReader\(\)/);
  for (const kind of ["status", "delta", "reset", "reply", "error"]) {
    assert.ok(screen.includes(`"${kind}"`), `missing event kind ${kind}`);
  }
  assert.match(client, /EXPO_PUBLIC_SITE_URL/);
  // No keys or privileged credentials in the client.
  assert.ok(!/apiKey|secret|service_role|SUPABASE_SERVICE/.test(client));
});

test("assistant types mirror the server contract", () => {
  const types = mobile("src/features/map-ai/types.ts");
  const server = main("lib/ai/map-assistant.ts");
  for (const field of ["answer", "options", "places", "offTopic", "grounded", "unsure", "park", "followUps", "verified", "nearestKnown", "fallback", "needsLocation"]) {
    assert.ok(types.includes(field), `type missing field ${field}`);
    assert.ok(server.includes(field), `server contract field ${field} drifted`);
  }
});

test("the area list matches the website's public areas", () => {
  const areas = mobile("src/features/map-ai/areas.ts");
  const server = main("lib/map-location.ts");
  // Every Epe Division town from the server file must exist on mobile.
  const townBlock = server.match(/const EPE_TOWNS = \[([\s\S]*?)\];/)?.[1] ?? "";
  const towns = [...townBlock.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  assert.ok(towns.length >= 20, "unexpectedly few server towns; check the server file");
  for (const town of towns) {
    assert.ok(areas.includes(`"${town}"`), `mobile area list is missing ${town}`);
  }
  // GPS is coarsened to ~110 m exactly like the server does.
  assert.match(areas, /Math\.round\(value \* 1000\) \/ 1000/);
  assert.match(server, /Math\.round\(value \* 1000\) \/ 1000/);
});

test("location is permission-first, coarse, and never persisted", () => {
  const location = mobile("src/features/map-ai/location.ts");
  const screen = mobile("app/map-ai/index.tsx");
  assert.match(screen, /requestForegroundPermissionsAsync/);
  assert.match(screen, /LocationAccuracy\.Balanced/);
  // Refusal is never a dead end: the manual picker is offered.
  assert.match(screen, /setShowAreaPicker\(true\)/);
  // No persistent storage of location anywhere.
  assert.ok(!/SecureStore|AsyncStorage|localStorage/.test(location), "location must not be persisted");
  assert.match(location, /approximate: true/);
});

test("the chat screen streams answers and renders structured replies only", () => {
  const screen = mobile("app/map-ai/index.tsx");
  assert.match(screen, /askMapAssistant/);
  assert.match(screen, /AbortController/);
  assert.match(screen, /SUGGESTIONS/);
  // Structured rendering comes from the server's reply object.
  const answer = mobile("src/features/map-ai/answer.tsx");
  assert.match(answer, /reply\.options\.length > 0/);
  assert.match(answer, /reply\.places\.map/);
  assert.match(answer, /reply\.followUps\.map/);
});

test("place pins hand off to Google Maps without any in-app map key", () => {
  const answer = mobile("src/features/map-ai/answer.tsx");
  assert.match(answer, /google\.com\/maps\/search\/\?api=1/);
  assert.match(answer, /Linking\.openURL/);
  // No native map SDK key is bundled.
  const appConfig = mobile("app.json");
  assert.ok(!/googleMapsApiKey|MAPBOX|apiKeyValue/i.test(appConfig), "no map API key may be committed");
});

test("Map AI is reachable from Home and Discover, not buried", () => {
  const home = mobile("app/(tabs)/home/index.tsx");
  const discover = mobile("app/(tabs)/discover/index.tsx");
  assert.match(home, /router\.push\("\/map-ai"\)/);
  assert.match(discover, /router\.push\("\/map-ai"\)/);
  const layout = mobile("app/_layout.tsx");
  assert.match(layout, /map-ai\/index/);
});

test("expo-location is installed and registered", () => {
  const pkg = JSON.parse(mobile("package.json"));
  assert.ok(pkg.dependencies["expo-location"], "expo-location missing");
  const appConfig = mobile("app.json");
  assert.ok(appConfig.includes('"expo-location"'), "expo-location plugin missing from app.json");
});
