import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..", "apps", "mobile");
const read = (path) => readFileSync(join(root, path), "utf8");
const engine = await import("../apps/mobile/src/features/journey/engine.ts");
const { resolveDeepLink } = await import("../apps/mobile/src/lib/deep-links.ts");

const EPE = { lat: 6.5841, lng: 3.9834 };
const NORTH_1KM = { lat: 6.5841 + 1000 / 111_195, lng: 3.9834 };

test("journey distance, time and the away line", () => {
  const d = engine.haversine(EPE, NORTH_1KM);
  assert.ok(Math.abs(d - 1000) < 5, `about 1 km, got ${d}`);
  assert.equal(engine.formatDistance(3200), "3.2 km");
  assert.equal(engine.formatDistance(240), "240 m");
  assert.equal(engine.formatMinutes(540), "9 min");
  assert.equal(engine.formatMinutes(3900), "1 h 5 min");
  assert.equal(engine.awayLine(3200, "driving", 540), "3.2 km away · about 9 min by car");
  assert.match(engine.awayLine(1200, "walking"), /^1\.2 km away · about 15 min on foot$/);
  // Okada is a little quicker than the car's free-flow time on the same road.
  assert.ok(engine.travelSeconds(3200, "okada", 540) < 540);
});

test("journey parses router steps into spoken instructions", () => {
  const route = engine.parseOsrm({
    routes: [{
      distance: 1000, duration: 120,
      geometry: { coordinates: [[EPE.lng, EPE.lat], [NORTH_1KM.lng, NORTH_1KM.lat]] },
      legs: [{ steps: [
        { distance: 600, name: "Lagos Road", maneuver: { type: "depart", location: [EPE.lng, EPE.lat] } },
        { distance: 400, name: "Market Street", maneuver: { type: "turn", modifier: "left", location: [3.9834, 6.5895] } },
        { distance: 0, name: "", maneuver: { type: "roundabout", exit: 2, location: [3.9834, 6.59] } },
        { distance: 0, name: "", maneuver: { type: "arrive", location: [NORTH_1KM.lng, NORTH_1KM.lat] } },
      ] }],
    }],
  });
  assert.ok(route);
  assert.equal(route.source, "router");
  assert.deepEqual(route.steps.map((s) => s.instruction), ["Head off along Lagos Road", "Turn left onto Market Street", "At the roundabout, take the 2nd exit", "You will arrive at your destination"]);
  assert.equal(engine.parseOsrm({ routes: [] }), null);
  assert.equal(engine.parseOsrm(null), null);
  assert.equal(engine.spokenNext(route.steps[1], 200), "In 200 m, turn left onto Market Street");
});

test("journey progress: remaining distance, off-route and arrival within 50 m", () => {
  const route = engine.straightRoute(EPE, NORTH_1KM);
  const start = engine.progressOn(route, EPE, NORTH_1KM);
  assert.ok(Math.abs(start.remaining - 1000) < 5);
  assert.equal(start.arrived, false);
  const near = { lat: NORTH_1KM.lat - 30 / 111_195, lng: NORTH_1KM.lng };
  assert.equal(engine.progressOn(route, near, NORTH_1KM).arrived, true);
  const off = { lat: 6.5891, lng: 3.9834 + 200 / 110_600 };
  assert.ok(engine.progressOn(route, off, NORTH_1KM).offRoute > engine.OFF_ROUTE_METERS);
  assert.equal(engine.ARRIVAL_METERS, 50);
});

test("journey routers are public OpenStreetMap services and the cache key is coarse", () => {
  assert.equal(new URL(engine.routerUrl(EPE, NORTH_1KM, "driving")).host, "router.project-osrm.org");
  assert.equal(new URL(engine.routerUrl(EPE, NORTH_1KM, "walking")).host, "routing.openstreetmap.de");
  assert.equal(engine.routeCacheKey({ lat: 6.58412, lng: 3.98341 }, NORTH_1KM, "okada"), engine.routeCacheKey({ lat: 6.58431, lng: 3.98349 }, NORTH_1KM, "okada"));
});

test("journey store: location only in use, background service, spoken guidance, never sent to EPE LAWA", () => {
  const store = read("src/features/journey/store.ts");
  for (const piece of ["TaskManager.defineTask(JOURNEY_TASK", "foregroundService", "Journey in progress", "Speech.speak", "toggleMute", "You have arrived", "requestBackgroundPermissionsAsync", "cleanUpJourneyOnLaunch", "Finding a new route", "You are offline"]) {
    assert.ok(store.includes(piece), `journey store lost ${piece}`);
  }
  assert.doesNotMatch(store, /siteRequest|supabase\(\)/, "positions never go to EPE LAWA");
  const ui = read("src/features/journey/journey-ui.tsx");
  assert.ok(ui.includes("Epe Lawa uses your location to show distance and guide your journey"));
  for (const piece of ["Open settings", "Start without location", "Start Journey", "Call", "WhatsApp", "Rate", "Stop"]) assert.ok(ui.includes(`"${piece}"`) || ui.includes(piece), `journey UI lost ${piece}`);
  assert.ok(read("app/_layout.tsx").includes("features/journey/store"), "the background task is registered at launch");
});

test("deep links reach Itan, support tickets and admin alerts only through the allowlist", () => {
  const id = "0b4c7a1e-1234-4abc-9def-0123456789ab";
  assert.equal(resolveDeepLink("/itan-story/oba-of-epe-1a2b3c"), "/itan-story/oba-of-epe-1a2b3c");
  assert.equal(resolveDeepLink("https://epelawa.com/itan-ilu-mi"), "/(tabs)/itan");
  assert.equal(resolveDeepLink(`/support-tickets/${id}`), `/support-tickets/${id}`);
  assert.equal(resolveDeepLink("/support-tickets"), "/support-tickets");
  assert.equal(resolveDeepLink("/support-tickets/not-a-uuid"), null);
  assert.equal(resolveDeepLink(`/admin/business?id=${id}`), `/admin/listing-review?id=${id}`);
  assert.equal(resolveDeepLink(`/admin/support/${id}`), `/admin/support/${id}`);
  assert.equal(resolveDeepLink("/admin/alerts"), "/admin/alert-rules");
  assert.equal(resolveDeepLink("/admin/danger"), null);
  assert.equal(resolveDeepLink("/admin/business?id=1;drop"), null);
});

test("Itan Ilu Mi: a normal tab in the bar, reader screens, admin-only publishing, Home strip", () => {
  const layout = read("app/(tabs)/_layout.tsx");
  const order = ["home", "news", "square", "itan", "discover", "radio"].map((name) => layout.indexOf(`name="${name}"`));
  assert.ok(order.every((i, n) => i > 0 && (n === 0 || i > order[n - 1])), "tab order Home, News, Square, Itan Ilu Mi, Discover, Radio");
  // Itan Ilu Mi is a normal flat tab (no ring, glow or raise): only its book icon differs.
  const bar = read("src/components/ui/tab-bar.tsx");
  assert.match(bar, /itan: \["book", "book-outline"\]/);
  assert.doesNotMatch(bar, /CENTER_TAB|CenterTab|LinearGradient/);
  for (const file of ["app/(tabs)/itan/index.tsx", "app/itan-story/[slug].tsx", "app/admin/itan.tsx", "src/features/itan/strip.tsx"]) assert.ok(existsSync(join(root, file)), `${file} exists`);
  const story = read("app/itan-story/[slug].tsx");
  for (const piece of ["useAudioPlayer", "markItanOpened", "openShare", "toggle(s.id)"]) assert.ok(story.includes(piece), `story screen lost ${piece}`);
  const admin = read("app/admin/itan.tsx");
  assert.match(admin, /capability="history.review"/);
  for (const piece of ["staff_itan_save", "Publish now", "Schedule", "Save draft", "Featured", "Pinned", "reads", "Add cover from device", "saveItanPdf"]) assert.ok(admin.includes(piece), `Itan admin lost ${piece}`);
  const documentEditor = read("src/features/itan/admin-document.tsx");
  assert.ok(documentEditor.includes("Choose PDF from device"), "Itan admin lost the device PDF picker");
  for (const piece of ["form.set('description', '')", "form.set('language', '')", "form.set('author_source', '')", "form.set('rights_note', '')"]) assert.ok(documentEditor.includes(piece), `Itan PDF omitted required internal metadata ${piece}`);
  assert.ok(admin.indexOf("if (pdf && story)") < admin.indexOf("const initialStatus"), "existing stories upload the PDF before publication changes");
  for (const piece of ["Story text", "Summary", "Cover description", "Credit", "Pictures in the story", "Audio reading", "PDF author", "Publication rights"]) assert.doesNotMatch(admin, new RegExp(piece), `Itan admin retained obsolete field ${piece}`);
  // Members never publish: the reader code has no write path.
  assert.doesNotMatch(read("src/features/itan/api.ts"), /\.insert\(|\.update\(|staff_itan_save/);
  const home = read("app/(tabs)/home/index.tsx");
  assert.ok(home.indexOf("<ItanStrip") > 0 && home.indexOf("<ItanStrip") < home.indexOf("Trending now */"), "Itan strip sits before Trending");
});

test("support tickets, active devices and admin alert rules are wired", () => {
  const account = read("app/account.tsx");
  assert.ok(account.includes("Help & Support") && account.includes("/support-tickets"));
  assert.ok(account.includes("/security/devices"));
  const api = read("src/features/support/api.ts");
  for (const rpc of ["member_support_open", "member_support_reply", "member_support_tickets", "member_support_ticket"]) assert.ok(api.includes(rpc), `support api lost ${rpc}`);
  assert.ok(read("app/support-tickets/[id].tsx").includes("This is solved"));
  const devices = read("app/security/devices.tsx");
  assert.ok(devices.includes("member_devices") && devices.includes("member_device_sign_out"));
  const service = read("src/features/notifications/service.ts");
  for (const channel of ['"listings"', '"support"', '"admin"', '"admin_urgent"', '"journey"']) assert.ok(service.includes(`setNotificationChannelAsync(${channel}`), `channel ${channel}`);
  assert.ok(service.includes("deviceName: deviceName()"));
  const rules = read("app/admin/alert-rules.tsx");
  for (const piece of ["staff_notification_prefs_save", "staff_notification_rule_save", "staff_notification_override_save", "staff_notify_test", "Quiet hours", "Escalate"]) assert.ok(rules.includes(piece), `alert rules lost ${piece}`);
});
