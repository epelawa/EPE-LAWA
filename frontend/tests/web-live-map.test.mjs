// C7 (turn 101): the website map works like the app's Map AI map — the newest
// answer's places are pins, the road route is drawn with its time and distance,
// map styles switch with a backup, and the visitor can follow the way.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { distanceText, durationText, osrmRouteUrl, pinsFor, routeFor, withGoal, MAX_PINS } from "../apps/main/lib/map-pins.ts";
import { contentSecurityPolicy } from "../apps/main/lib/csp.ts";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const assistant = read("frontend/apps/main/app/map/map-assistant.tsx");
const liveMap = read("frontend/apps/main/app/map/live-map.tsx");
const appHtml = read("frontend/apps/mobile/src/features/map-ai/map-html.ts");
const appPins = read("frontend/apps/mobile/src/features/map-ai/ask-answer.tsx");

test("answer places become pins exactly as in the app", () => {
  const reply = {
    places: [
      { name: "Epe General Hospital", query: "x", latitude: 6.58, longitude: 3.98, pinSource: "verified" },
      { name: "Duplicate", query: "x", latitude: 6.58, longitude: 3.98 },
      { name: "No point", query: "x" },
      { name: "Fish market", query: "x", latitude: 6.59, longitude: 3.99, pinSource: "openstreetmap" },
    ],
  };
  assert.deepEqual(pinsFor(reply), [
    { name: "Epe General Hospital", lat: 6.58, lng: 3.98, verified: true },
    { name: "Fish market", lat: 6.59, lng: 3.99, verified: false },
  ]);
  assert.deepEqual(pinsFor({ places: [], unsure: true, nearestKnown: { name: "Epe garage", latitude: 6.6, longitude: 3.97 } }).map((p) => p.name), ["Epe garage"]);
  assert.deepEqual(pinsFor({ offTopic: true, places: reply.places }), []);
  assert.deepEqual(pinsFor(null), []);
  const many = { places: Array.from({ length: 20 }, (_, i) => ({ name: `P${i}`, latitude: 6.5 + i / 1000, longitude: 3.9 })) };
  assert.equal(pinsFor(many).length, MAX_PINS);
  // The app keeps the same limit and dedupe rule.
  assert.match(appPins, /\.slice\(0, 12\)/);
  assert.match(appPins, /toFixed\(5\)/);
});

test("the destination joins the pins and the route goes from you to the first place", () => {
  const pins = [{ name: "A", lat: 6.58, lng: 3.98, verified: true }];
  assert.equal(withGoal(pins, { label: "Market", latitude: 6.6, longitude: 3.95 }).length, 2);
  assert.equal(withGoal(pins, { label: "Same", latitude: 6.5801, longitude: 3.9801 }).length, 1);
  assert.equal(withGoal(pins, { label: "Area only" }).length, 1);
  const me = { lat: 6.57, lng: 3.97 };
  assert.deepEqual(routeFor(pins, me), { from: { ...me, name: "Your location" }, to: { lat: 6.58, lng: 3.98, name: "A" } });
  assert.equal(routeFor(pins, null), null);
  const two = [...pins, { name: "B", lat: 6.6, lng: 3.95, verified: false }];
  assert.equal(routeFor(two, null)?.to.name, "B");
  assert.equal(routeFor([], me), null);
});

test("route time and distance read the same as on the app", () => {
  assert.equal(distanceText(850), "850 m");
  assert.equal(distanceText(4321), "4.3 km");
  assert.equal(distanceText(23456), "23 km");
  assert.equal(durationText(20), "1 min");
  assert.equal(durationText(4000), "1 h 7 min");
  const url = osrmRouteUrl({ from: { lat: 6.571234567, lng: 3.97, name: "a" }, to: { lat: 6.58, lng: 3.98, name: "b" } });
  // Exact host comparisons (never substring checks on a URL).
  const parsed = new URL(url);
  assert.equal(parsed.protocol, "https:");
  assert.equal(parsed.hostname, "router.project-osrm.org");
  assert.equal(parsed.pathname, "/route/v1/driving/3.97000,6.57123;3.98000,6.58000");
  assert.equal(parsed.searchParams.get("overview"), "full");
  assert.equal(parsed.searchParams.get("geometries"), "geojson");
  const appRouter = appHtml.match(/https:\/\/([a-z0-9.-]+)\/route\/v1\/driving\//);
  assert.equal(appRouter?.[1], "router.project-osrm.org", "the app map uses the same OSRM route service");
});

test("the live map uses the app's map styles, backup and markers", () => {
  for (const tiles of ["Canvas/World_Light_Gray_Base", "tile.openstreetmap.org", "World_Street_Map", "World_Imagery"]) {
    assert.ok(liveMap.includes(tiles), tiles);
    assert.ok(appHtml.includes(tiles), tiles);
  }
  assert.match(liveMap, /failed >= 6 && loaded === 0/);
  assert.match(liveMap, /ROUTE_TIMEOUT_MS = 8000/);
  assert.match(liveMap, /"straight line"/);
  assert.match(liveMap, /import\("leaflet"\)/);
  // Leaflet is a pinned dependency, never a CDN script on the website.
  assert.equal(JSON.parse(read("frontend/apps/main/package.json")).dependencies.leaflet, "1.9.4");
  const hosts = [...liveMap.matchAll(/https:\/\/([a-z0-9.-]+)/gi)].map((found) => found[1].toLowerCase());
  assert.ok(hosts.every((host) => host !== "unpkg.com" && !host.endsWith(".unpkg.com")), "no CDN script");
});

test("the page shows the map with controls, hides it in low-data mode and lets people follow the way", () => {
  assert.match(assistant, /dynamic\(\(\) => import\("\.\/live-map"\), \{ ssr: false/);
  assert.match(assistant, /const showMap = !lowData && !mapHidden && !mapFailed;/);
  assert.match(assistant, /aria-label="Show all places"/);
  assert.match(assistant, /aria-label=\{userPoint \? "Show my location" : "Use my location"\}/);
  assert.match(assistant, /aria-label=\{`Map style: \$\{MAP_LAYER_NAMES\[layer\]\}\. Change`\}/);
  assert.match(assistant, /aria-label="Hide the map"/);
  assert.match(assistant, /MAP_HIDDEN_KEY = "epelawa_map_hidden"/);
  // Following uses the live position on this page only; it ends on arrival, on New chat and on leaving.
  assert.match(assistant, /navigator\.geolocation\.watchPosition\(/);
  assert.match(assistant, /ARRIVED_METERS = 60/);
  assert.match(assistant, /function newChat\(\)[\s\S]*?stopFollowing\(\);/);
  assert.match(assistant, /clearWatch\(watchRef\.current\)/);
  const following = assistant.match(/function startFollowing[\s\S]*?\n  }\n/)?.[0] ?? "";
  assert.ok(following.length > 0);
  assert.doesNotMatch(following, /fetch\(|localStorage/);
});

test("the security policy lets the page ask the road router, and nothing else new", () => {
  for (const nonce of [null, "abc"]) {
    const policy = contentSecurityPolicy(nonce);
    assert.match(policy, /connect-src [^;]*https:\/\/router\.project-osrm\.org/);
    assert.match(policy, /img-src 'self' data: https:/);
    assert.doesNotMatch(policy, /script-src[^;]*unpkg/);
  }
});

test("the security policy lets Supabase realtime's wss:// socket through, same host only", () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://igqmybuiovaxqmrteebd.supabase.co";
  try {
    const policy = contentSecurityPolicy(null);
    assert.match(policy, /connect-src [^;]*https:\/\/igqmybuiovaxqmrteebd\.supabase\.co/);
    assert.match(policy, /connect-src [^;]*wss:\/\/igqmybuiovaxqmrteebd\.supabase\.co/);
    assert.doesNotMatch(policy, /wss:\/\/(?!(?:igqmybuiovaxqmrteebd)\.supabase\.co)/);
  } finally {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  }
});

test("new and reopened conversations on the website start without a destination, like the app", () => {
  assert.match(assistant, /function newChat\(\)[\s\S]*?setGoal\(null\);/);
  assert.match(assistant, /function reopen\(entry: HistoryEntry\)[\s\S]*?setGoal\(null\);[\s\S]*?stopFollowing\(\);/);
});
