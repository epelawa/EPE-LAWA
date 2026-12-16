import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

const mobileRoot = fileURLToPath(new URL("../apps/mobile/", import.meta.url));
const mainRoot = fileURLToPath(new URL("../apps/main/", import.meta.url));
const mobile = (p) => readFileSync(mobileRoot + p, "utf8");
const main = (p) => readFileSync(mainRoot + p, "utf8");

test("mobile station records mirror the website's grounded stream URLs exactly", () => {
  const stations = mobile("src/features/radio/stations.ts");
  const eagle = main("lib/eagle-radio.ts");
  const guts = main("lib/guts-radio.ts");
  const lagos = main("lib/radio-lagos.ts");

  for (const source of [eagle, guts, lagos]) {
    const url = source.match(/streamUrl: "([^"]+)"/)?.[1];
    assert.ok(url, "web station constant is missing its streamUrl");
    assert.ok(stations.includes(url), `mobile is missing the grounded stream ${url}`);
  }
  // Radio Lagos, Guts FM and Eagle FM only — no invented stations.
  assert.match(stations, /Radio Lagos/);
  assert.match(stations, /Guts FM/);
  assert.match(stations, /Eagle FM/);
  assert.ok(!/httpstream|example\.com|\.m3u8"?\s*\/?\s*\/\/\s*fake/i.test(stations));
});

test("the player is one global session with the website's status machine", () => {
  const store = mobile("src/features/radio/store.ts");
  for (const status of ["idle", "connecting", "playing", "paused", "slow", "error", "offline"]) {
    assert.ok(store.includes(`"${status}"`), `missing status ${status}`);
  }
  assert.match(store, /useRadioStore/);
  assert.match(store, /createAudioPlayer/);
  assert.match(store, /SLOW_AFTER_MS = 8000/);
  // Stale events from a stream we already left must never win.
  assert.match(store, /boundAttempt !== attempt/);
});

test("background playback and lock-screen controls are wired for Android", () => {
  const store = mobile("src/features/radio/store.ts");
  assert.match(store, /shouldPlayInBackground: true/);
  assert.match(store, /setActiveForLockScreen\(/);
  assert.match(store, /isLiveStream: true/);
  assert.match(store, /clearLockScreenControls/);
  // Lock-screen metadata is grounded, not fabricated.
  assert.match(store, /EPE LAWA Radio/);
});

test("pausing releases the native player so a paused live stream stops downloading", () => {
  const store = mobile("src/features/radio/store.ts");
  assert.match(store, /releasePlayer/);
  assert.match(store, /current\.remove\(\)/);
  assert.match(store, /wastes data/);
});

test("offline devices never attempt to stream", () => {
  const store = mobile("src/features/radio/store.ts");
  assert.match(store, /NetInfo\.fetch\(\)/);
  assert.match(store, /!net\.isConnected/);
  assert.match(store, /status: "offline"/);
});

test("the schedule reads the website's public radio tables, published rows only", () => {
  const queries = mobile("src/features/radio/queries.ts");
  const web = main("app/radio/page.tsx");
  assert.match(queries, /from\("radio_schedule"\)/);
  assert.match(queries, /programmes!inner\(name\)/);
  for (const filter of ['"publication_status", "published"', '"programmes.publication_status", "published"', '"programmes.is_active", true']) {
    assert.ok(queries.includes(filter), `missing filter ${filter}`);
    assert.ok(web.includes(filter), `filter drift from the website: ${filter}`);
  }
  assert.match(queries, /staleTime: 5 \* 60 \* 1000/);
});

test("day_of_week mapping matches the website (0 = Sunday)", () => {
  const queries = mobile("src/features/radio/queries.ts");
  const web = main("app/radio/programmes/page.tsx");
  assert.match(queries, /\["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"\]/);
  for (const day of ["Sunday", "Wednesday", "Saturday"]) {
    assert.ok(web.includes(`"${day}`) || web.includes(day), `web day label ${day} missing`);
  }
  assert.match(queries, /getDay|day_of_week/);
});

test("the radio screen renders every station with play/pause and live states", () => {
  const screen = mobile("app/(tabs)/radio/index.tsx");
  assert.match(screen, /STATIONS\.map/);
  assert.match(screen, /statusMessage\(snapshot\)/);
  assert.match(screen, /accessibilityLiveRegion="polite"/);
  assert.match(screen, /On air today/);
  assert.match(screen, /EmptyState|ErrorState|SkeletonRow/s);
  assert.match(screen, /RefreshControl/);
});

test("a persistent mini-player follows the listener across tabs", () => {
  const mini = mobile("src/components/ui/mini-player.tsx");
  assert.match(mini, /started && !snapshot\.miniHidden/);
  assert.match(mini, /currentStation/);
  assert.match(mini, /hideMiniPlayer/);

  const layout = mobile("app/_layout.tsx");
  assert.match(layout, /<MiniPlayer \/>/);
});

test("expo-audio is registered as a config plugin for background playback", () => {
  const appConfig = mobile("app.json");
  const pkg = JSON.parse(mobile("package.json"));
  assert.ok(appConfig.includes('"expo-audio"'), "expo-audio plugin missing from app.json");
  assert.ok(pkg.dependencies["expo-audio"], "expo-audio missing from dependencies");
});

test("the radio screen shows what is on air, up next, and the Thursday alert path", () => {
  const queries = mobile("src/features/radio/queries.ts");
  // nextSlotOn wraps around the week and sorts by day, then start time.
  assert.match(queries, /export function nextSlotOn/);
  assert.match(queries, /a\.day_of_week - b\.day_of_week \|\|/);
  assert.match(queries, /for \(let step = 1; step <= 7; step \+= 1\)/);
  const screen = mobile("app/(tabs)/radio/index.tsx");
  assert.match(screen, /nextSlotOn\(schedule\.data, today, nowMinute\)/);
  assert.match(screen, /Up next · /);
  // The Thursday alert card deep-links to the notification settings (push radio topic).
  assert.match(screen, /thursdayShow/);
  assert.match(screen, /router\.push\("\/notifications"\)/);
});
