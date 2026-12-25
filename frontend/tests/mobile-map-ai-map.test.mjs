import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..", "apps", "mobile");
const read = (path) => readFileSync(join(root, path), "utf8");
const html = await import("../apps/mobile/src/features/map-ai/map-html.ts");

test("map page loads Leaflet only with subresource integrity", () => {
  const page = html.mapHtml("light");
  assert.match(page, /leaflet@1\.9\.4\/dist\/leaflet\.js" integrity="sha384-[A-Za-z0-9+/=]{64}"/);
  assert.match(page, /leaflet@1\.9\.4\/dist\/leaflet\.css" integrity="sha384-[A-Za-z0-9+/=]{64}"/);
  assert.match(page, /OpenStreetMap/, "map tiles must credit OpenStreetMap");
  // Place names are untrusted text: set with textContent, never innerHTML.
  assert.match(page, /label\.textContent = pin\.name/);
  assert.doesNotMatch(page, /innerHTML\s*=\s*pin/);
});

test("map routes come from a real router and fall back honestly", () => {
  const page = html.mapHtml("light");
  const router = page.match(/var url = "([^"]+)"/);
  assert.ok(router, "the page builds a router URL");
  const routerUrl = new URL(router[1]);
  assert.equal(routerUrl.protocol, "https:");
  assert.equal(routerUrl.host, "router.project-osrm.org");
  assert.equal(routerUrl.pathname, "/route/v1/driving/");
  assert.match(page, /straight line/, "the fallback must say it is a straight line, not a route");
  assert.match(page, /ok: false, seconds: null/, "no travel time is reported without a real route");
});

test("map events from the page are parsed defensively", () => {
  assert.deepEqual(html.parseMapEvent('{"type":"ready"}'), { type: "ready" });
  assert.deepEqual(html.parseMapEvent('{"type":"route","ok":true,"seconds":180,"meters":1200,"via":"Lagos Road"}'), { type: "route", ok: true, seconds: 180, meters: 1200, via: "Lagos Road" });
  assert.equal(html.parseMapEvent('{"type":"route","meters":"far"}'), null);
  assert.equal(html.parseMapEvent("not json"), null);
  assert.equal(html.parseMapEvent('{"type":"navigate","url":"https://evil.example"}'), null);
  const script = html.commandScript({ type: "focus", lat: 6.5, lng: 3.9 });
  assert.match(script, /^window\.__epeMap && window\.__epeMap\(\{/);
  assert.doesNotMatch(html.commandScript({ type: "data", pins: [{ name: "a\u2028b", lat: 1, lng: 2, verified: true }], user: null, route: null, padBottom: 0 }), /\u2028/);
});

test("map WebView is locked down like the live player", () => {
  const view = read("src/features/map-ai/map-view.tsx");
  for (const prop of ["originWhitelist={[MAP_BASE_URL]}", "onShouldStartLoadWithRequest", "setSupportMultipleWindows={false}", "javaScriptCanOpenWindowsAutomatically={false}", "allowFileAccess={false}", "geolocationEnabled={false}", 'mediaCapturePermissionGrantType="deny"', "incognito"]) {
    assert.ok(view.includes(prop), `map WebView must set ${prop}`);
  }
  assert.match(view, /parseMapEvent\(event\.nativeEvent\.data\)/);
});

test("Map AI screen is the map + answer sheet layout and keeps its features", () => {
  const screen = read("app/map-ai/index.tsx");
  for (const piece of ["<AskMapView", "PanResponder", "<AskAnswer", 'placeholder="Ask a question"', "voice.start()", "setHistoryOpen(true)", "newChat", "useMyLocation", "reportAnswer", "toggleSpeak", "retry", "waiting", '<StatusBar style="dark"']) {
    assert.ok(screen.includes(piece), `Map AI screen lost ${piece}`);
  }
  const answer = read("src/features/map-ai/ask-answer.tsx");
  // Pins and routes only from coordinates the server sent.
  assert.match(answer, /typeof place\.latitude === "number"/);
  assert.match(answer, /without traffic/);
  const directions = answer.match(/`(https:\/\/[^`$]*\/maps\/dir\/\?api=1)/);
  assert.ok(directions, "directions open Google Maps");
  assert.equal(new URL(directions[1]).host, "www.google.com");
});

test("map tiles need no API key and fall back instead of showing a broken map", () => {
  const page = html.mapHtml("light");
  // CARTO basemaps now return an "API key required" image instead of the map.
  assert.doesNotMatch(page, /cartocdn|basemaps\.carto/);
  const tileHosts = [...page.matchAll(/"(https:\/\/[^"{]+)/g)].map((m) => new URL(m[1]).host);
  assert.ok(tileHosts.some((host) => host === "server.arcgisonline.com"), "Esri night, street and satellite tiles");
  assert.ok(tileHosts.some((host) => host === "tile.openstreetmap.org"), "OpenStreetMap street tiles");
  assert.match(page, /Canvas\/World_Light_Gray_Base/, "the map is always light, even in dark mode");
  assert.doesNotMatch(page, /World_Dark_Gray/);
  assert.match(page, /Reference\/World_Boundaries_and_Places/, "satellite has place labels");
  assert.match(page, /failed >= 6 && loaded === 0/, "a failing provider switches to the backup style");
  assert.match(page, /OpenStreetMap<\/a> contributors/, "OpenStreetMap attribution stays visible");
});

test("offline map routes reuse the phone's saved route and say so", () => {
  const page = html.mapHtml("light");
  // A successful router answer is saved on this phone (like journey mode does).
  assert.match(page, /localStorage\.getItem\("epeSavedRoutes"/);
  assert.match(page, /localStorage\.setItem\("epeSavedRoutes"/);
  assert.match(page, /while \(keys\.length > 10\)/, "the saved-route cache is capped");
  // Every router failure path (no route, timeout, network error) checks the saved route first.
  const fallbacks = page.match(/= savedRoutesRead\(route\)/g) ?? [];
  assert.equal(fallbacks.length, 3, "no-route, timeout and catch paths all try the saved route");
  assert.match(page, /saved route \(offline\)/, "a saved route is labelled honestly, never shown as live");
  assert.match(page, /dashArray: "2 9"/, "a saved route is drawn dashed so it cannot be mistaken for a live answer");
  // A saved route never invents travel time: the app still receives ok:false / seconds:null.
  assert.match(page, /ok: false, seconds: null, meters: hit\.meters/);
  // Storage content is untrusted: parse wrapped, points filtered, stale entries dropped.
  assert.match(page, /try \{[\s\S]*?JSON\.parse\(localStorage\.getItem\("epeSavedRoutes"[\s\S]*?\} catch \(e\) \{ return null; \}/);
  assert.match(page, /7 \* 86400000/, "saved routes expire after a week, matching journey mode");
  assert.match(page, /line\.filter\(function \(p\) \{ return Array\.isArray\(p\) && isFinite\(p\[0\]\) && isFinite\(p\[1\]\); \}\)/);
});
