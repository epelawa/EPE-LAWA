import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { STATIONS, stationById, STREAM_KBPS, lowDataUrl } from "../apps/mobile/src/features/radio/stations.ts";
import { screenshotSize, screenshotFilename, screenshotExportSize } from "../apps/mobile/src/features/screenshot/export-core.ts";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("retained mobile station catalogue is complete; old saved station IDs fall back safely", () => {
  assert.deepEqual(STATIONS.map((station) => station.id), ["lagos", "guts"]);
  assert.deepEqual(Object.keys(STREAM_KBPS), ["lagos", "guts"]);
  assert.equal(stationById("eagle").id, "lagos");
  assert.equal(stationById("unknown").id, "lagos");
  for (const station of STATIONS) {
    assert.equal(stationById(station.id), station);
    assert.equal(lowDataUrl(station, null), null);
    assert.equal(lowDataUrl(station, "https://radio.example.invalid/low"), `https://radio.example.invalid/low/${station.id}.aac`);
  }
});

test("member footer displays version only; internal build/version detection is retained", () => {
  const account = read("frontend/apps/mobile/app/account.tsx");
  assert.match(account, /EPE LAWA · Version \{installedVersion\}/);
  assert.doesNotMatch(account, /currentAppBuild|EPE LAWA for Android · version/);
  assert.match(read("frontend/apps/mobile/src/lib/config.ts"), /export const APP_BUILD_ID/);
  assert.match(read("frontend/apps/mobile/src/features/app-update/store.ts"), /export function currentAppBuild/);
});

test("database schedule is weekly before restore drill; manual/safety and retention paths remain", () => {
  const backup = read(".github/workflows/db-backup.yml");
  const drill = read(".github/workflows/db-restore-drill.yml");
  assert.match(backup, /cron: "0 1 \* \* 0"/);
  assert.doesNotMatch(backup, /cron: "0 1 \* \* \*"/);
  assert.match(drill, /cron: "30 2 \* \* 0"/);
  assert.match(backup, /workflow_dispatch:/);
  assert.match(read(".github/workflows/db-restore.yml"), /safety/i);
  assert.match(backup, /db-backups\//);
  assert.match(read("docs/OWNER_GUIDE.md"), /up to a week of/);
  assert.match(read("frontend/apps/mobile/app/admin/backups.tsx"), /Weekly and on-demand database copies/);
});

test("screenshot geometry preserves full portrait, tall, landscape and tablet images", () => {
  for (const [width, height] of [[1080, 2400], [1080, 2700], [2400, 1080], [1536, 2048], [320, 3000]]) {
    for (const available of [240, 280, 320, 400]) {
      const size = screenshotSize(width, height, available);
      assert.ok(Math.abs(size.height / size.width - height / width) < 1e-10);
      assert.ok(size.width <= available);
      assert.ok(size.width <= width);
      const exported = screenshotExportSize(size.width + 40, size.height + 200);
      assert.equal(exported.width, 1080);
      assert.ok(Math.abs(exported.height / exported.width - (size.height + 200) / (size.width + 40)) <= 1 / 1080);
    }
  }
});

test("malformed dimensions and excessive export allocations fail safely", () => {
  for (const bad of [0, -1, NaN, Infinity]) {
    assert.throws(() => screenshotSize(bad, 100, 100));
    assert.throws(() => screenshotSize(100, bad, 100));
    assert.throws(() => screenshotSize(100, 100, bad));
    assert.throws(() => screenshotExportSize(bad, 100));
  }
  assert.throws(() => screenshotExportSize(1, 999999));
});

test("export names identify EpeLawa and local save time without unsafe filename characters", () => {
  const at = new Date(2026, 10, 26, 8, 9, 5, 42);
  assert.equal(screenshotFilename(at), "EpeLawa_2026-11-26_08-09-05-042.png");
  assert.match(screenshotFilename(at), /^[A-Za-z0-9_.-]+\.png$/);
  assert.notEqual(screenshotFilename(at), screenshotFilename(new Date(at.getTime() + 1)));
  assert.throws(() => screenshotFilename(new Date(NaN)));
});

test("screenshot export uses decoded dimensions, full-aspect scrollable preview and named files", () => {
  const source = read("frontend/apps/mobile/src/features/screenshot/branded-screenshot.tsx");
  assert.match(source, /Image\.getSize\(/);
  assert.doesNotMatch(source, /frameRatio|Math\.min\(rawRatio|width: window\.width, height: window\.height/);
  assert.match(source, /<ScrollView style=\{styles\.stage\}/);
  assert.match(source, /removeClippedSubviews=\{false\}/);
  assert.match(source, /resizeMode="contain"[^\n]*accessibilityLabel="Your complete screenshot"/);
  assert.match(source, /new File\(Paths\.cache, screenshotFilename/);
  assert.match(source, /await new File\(uri\)\.copy\(file\)/);
  assert.match(source, /MediaLibrary\.saveToLibraryAsync\(file\.uri\)/);
  assert.match(source, /Sharing\.shareAsync\(file\.uri/);
  assert.match(source, /!imageReady \|\| !logoReady \|\| capturing\.current/);
  assert.match(source, /releaseCapture\(uri\)/);
});
