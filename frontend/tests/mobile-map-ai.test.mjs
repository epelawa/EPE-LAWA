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
  // The phone's position is rounded to ~11 m exactly like the server keeps it.
  assert.match(areas, /Math\.round\(value \* 10000\) \/ 10000/);
  assert.match(server, /Math\.round\(value \* 10000\) \/ 10000/);
});

test("location is permission-first, rounded, and never persisted", () => {
  const location = mobile("src/features/map-ai/location.ts");
  const screen = mobile("app/map-ai/index.tsx");
  assert.match(screen, /requestForegroundPermissionsAsync/);
  assert.match(screen, /LocationAccuracy\.High/);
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
  assert.doesNotMatch(screen, /SUGGESTIONS|Try asking/);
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

test("Ably is reachable from Home and Discover, not buried", () => {
  const home = mobile("app/(tabs)/home/index.tsx");
  const discover = mobile("app/(tabs)/discover/index.tsx");
  assert.match(home, /label: "Ably"/);
  assert.match(home, /router\.push\("\/map-ai"\)/);
  assert.match(discover, /Ask Ably for directions/);
  assert.match(discover, /router\.push\("\/map-ai"\)/);
  assert.match(main("lib/navigation.ts"), /label: "Ably", href: "\/map"/);
  assert.match(main("components/site-header.tsx"), /\["\/map", "Ably"\]/);
  assert.match(main("components/news-footer.tsx"), /\["\/map", "Ably"\]/);
  const layout = mobile("app/_layout.tsx");
  assert.match(layout, /map-ai\/index/);
});

test("expo-location is installed and registered", () => {
  const pkg = JSON.parse(mobile("package.json"));
  assert.ok(pkg.dependencies["expo-location"], "expo-location missing");
  const appConfig = mobile("app.json");
  assert.ok(appConfig.includes('"expo-location"'), "expo-location plugin missing from app.json");
});

// Owner report (turn 114): with a destination picked on the map the AI still
// asked "Are you looking for directions within Epe, or are you travelling to
// Epe from another location?".
test("Ably finds the phone's position by itself and sends it with every question", () => {
  const screen = mobile("app/map-ai/index.tsx");
  const history = mobile("src/features/map-ai/history.ts");
  // On by default; v1 prefs (off by default) do not carry auto-location over.
  assert.match(history, /autoLocation: true,/);
  assert.match(history, /autoLocation: prefs\.autoLocation !== false/);
  assert.match(history, /const prefs = saved \?\? \{ speakAnswers: old\.speakAnswers \}/);
  // Permission is asked once, ever.
  assert.match(screen, /!history\.locationAsked[\s\S]{0,80}history\.setPref\("locationAsked", true\);\s*permission = await Location\.requestForegroundPermissionsAsync\(\)/);
  // A stale or missing fix is refreshed before asking, and the latest is read at send time.
  assert.match(screen, /await locateNow\(here \? 2500 : SEND_FIX_WAIT_MS\)/);
  assert.match(screen, /location: useMapLocation\.getState\(\)\.location,/);
  assert.match(screen, /destination: useMapLocation\.getState\(\)\.destination,/);
  // Refused: the area list, or a long press on the map ("I'm here" is the first choice, turn 132).
  assert.match(screen, /onSetHere=\{\(point\) => void onMapHold\(point\)\}/);
  assert.match(screen, /\{ id: "start", label: "I'm here \(start from this spot\)" \}/);
  assert.match(screen, /if \(choice === "start"\) \{\s*setPinned\(point\.lat, point\.lng\);/);
  assert.match(mobile("src/features/map-ai/map-html.ts"), /map\.on\("contextmenu"/);
});
