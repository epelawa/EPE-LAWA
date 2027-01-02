// Item 14: the app update popup (Admin Settings driven, "Remind me later" for a
// day, must-update minimum, "What's new") and the pointing tour.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { compareVersions, decideUpdate, parseVersion, readUpdateSettings, shouldAutoOpenUpdate, snoozeFor, storeLinks, updateFormProblem, updatePayload, SNOOZE_MS } = await import("../apps/mobile/src/features/app-update/decide.ts");
const { TOURS, TOUR_VERSION, arrowLeft, bubblePlacement, usableRect, stepOrder } = await import("../apps/mobile/src/features/tour/steps.ts");

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const settings = (patch = {}) => ({ latestVersion: "1.1.0", minVersion: "", notes: "Faster Ably", iosUrl: "", ...patch });
const NOW = Date.UTC(2026, 10, 26, 9);

test("versions compare as numbers, and malformed ones are ignored", () => {
  assert.deepEqual(parseVersion(" 1.10.2 "), [1, 10, 2]);
  for (const bad of ["", "v1.0", "1..0", "1.0.0.0.0", "1.0-beta", null, 3]) assert.equal(parseVersion(bad), null, String(bad));
  assert.equal(compareVersions([1, 10], [1, 9, 9]), 1);
  assert.equal(compareVersions([1, 1], [1, 1, 0]), 0);
  assert.equal(compareVersions([1, 0, 9], [1, 1]), -1);
  assert.deepEqual(readUpdateSettings({ latest_version: " 1.2 ", min_version: 5, notes: "x".repeat(600) }), { latestVersion: "1.2", minVersion: "", notes: "x".repeat(500), iosUrl: "" });
  assert.deepEqual(readUpdateSettings(null), { latestVersion: "", minVersion: "", notes: "", iosUrl: "" });
});

test("older builds get the popup; Remind me later is quiet for a day, for that version only", () => {
  const base = { current: "1.0.0", settings: settings(), snooze: null, now: NOW, platform: "android" };
  assert.deepEqual(decideUpdate(base), { kind: "optional", latest: "1.1.0", notes: "Faster Ably" });
  assert.equal(decideUpdate({ ...base, current: "1.1.0" }).kind, "none", "already up to date");
  assert.equal(decideUpdate({ ...base, current: "1.2.0" }).kind, "none", "newer than the store (a test build)");
  assert.equal(decideUpdate({ ...base, settings: settings({ latestVersion: "" }) }).kind, "none", "no latest version: no popup");
  assert.equal(decideUpdate({ ...base, current: null }).kind, "none", "unknown own version: never guess");

  const snooze = snoozeFor("1.1.0", NOW);
  assert.equal(snooze.until - NOW, SNOOZE_MS);
  assert.equal(SNOOZE_MS, 24 * 60 * 60 * 1000, "the user chose one day");
  assert.equal(decideUpdate({ ...base, snooze, now: NOW + SNOOZE_MS - 1 }).kind, "none");
  assert.equal(decideUpdate({ ...base, snooze, now: NOW + SNOOZE_MS }).kind, "optional", "back after a day");
  assert.equal(decideUpdate({ ...base, snooze, settings: settings({ latestVersion: "1.2.0" }) }).kind, "optional", "a newer release asks again");
});

test("below the minimum the update is required, even while snoozed", () => {
  const decision = decideUpdate({ current: "1.0.0", settings: settings({ minVersion: "1.0.5" }), snooze: snoozeFor("1.1.0", NOW), now: NOW, platform: "android" });
  assert.deepEqual(decision, { kind: "required", latest: "1.1.0", notes: "Faster Ably" });
  assert.equal(decideUpdate({ current: "1.0.5", settings: settings({ minVersion: "1.0.5" }), snooze: null, now: NOW, platform: "android" }).kind, "optional");
});

test("iPhones only see it once an App Store link is set; store links", () => {
  const base = { current: "1.0.0", snooze: null, now: NOW, platform: "ios" };
  assert.equal(decideUpdate({ ...base, settings: settings() }).kind, "none");
  assert.equal(decideUpdate({ ...base, settings: settings({ iosUrl: "https://apps.apple.com/ng/app/id1" }) }).kind, "optional");
  assert.deepEqual(storeLinks("android", "com.epelawa.mobile", ""), { primary: "market://details?id=com.epelawa.mobile", fallback: "https://play.google.com/store/apps/details?id=com.epelawa.mobile" });
});

test("automatic store opening requires Android, opt-in, an optional update and unmetered Wi-Fi", () => {
  const optional = { kind: "optional", latest: "1.1.0", notes: "" };
  const base = { platform: "android", autoUpdate: true, decision: optional, connection: "wifi", expensive: false };
  assert.equal(shouldAutoOpenUpdate(base), true);
  assert.equal(shouldAutoOpenUpdate({ ...base, platform: "ios" }), false);
  assert.equal(shouldAutoOpenUpdate({ ...base, autoUpdate: false }), false);
  assert.equal(shouldAutoOpenUpdate({ ...base, decision: { kind: "none" } }), false);
  assert.equal(shouldAutoOpenUpdate({ ...base, connection: "cellular" }), false);
  assert.equal(shouldAutoOpenUpdate({ ...base, connection: "unknown" }), false);
  assert.equal(shouldAutoOpenUpdate({ ...base, expensive: true }), false);
});

test("the admin form gives plain messages and the same rules as the database", () => {
  assert.equal(updateFormProblem(settings({ minVersion: "1.0.5" })), null);
  assert.match(updateFormProblem(settings({ latestVersion: "v2" })), /like 1\.1\.0/);
  assert.match(updateFormProblem(settings({ minVersion: "1.2" })), /can’t be newer/);
  assert.match(updateFormProblem(settings({ latestVersion: "", minVersion: "1.0" })), /latest version before a minimum/);
  assert.match(updateFormProblem(settings({ notes: "x".repeat(501) })), /under 500/);
  assert.equal(updateFormProblem(settings({ iosUrl: "https://example.com" })), "The App Store link must start with https://apps.apple.com/.");
  assert.deepEqual(Object.keys(updatePayload(settings())).sort(), ["ios_url", "latest_version", "min_version", "notes"]);
  const migration = read("backend/supabase/migrations/20270118090000_app_update_settings.sql");
  for (const code of ["minimum_above_latest", "invalid_version", "notes_too_long", "invalid_ios_url", "invalid_app_update"]) assert.ok(migration.includes(code), code);
});

test("the popup: Update now + Remind me later, required has no way out, never stacked", () => {
  const prompt = read("frontend/apps/mobile/src/features/app-update/update-prompt.tsx");
  assert.match(prompt, /label="Update now"/);
  assert.match(prompt, /\{required \? null : <Button label="Remind me later"/);
  assert.match(prompt, /onRequestClose=\{required \? \(\) => undefined : later\}/, "Android back cannot close a required update");
  assert.match(prompt, /What’s new/);
  assert.match(prompt, /required \|\| \(!notificationsBusy && !tourActive\)/, "an optional update waits for the notifications popup and the tour");
  assert.match(prompt, /NetInfo\.fetch/);
  assert.match(prompt, /shouldAutoOpenUpdate/);
  assert.match(prompt, /if \(didOpen && live\) await writeJson/);
  const notifications = read("frontend/apps/mobile/src/components/ui/notification-prompt.tsx");
  assert.match(notifications, /otherOverlay/, "the notifications popup waits for a required update or the tour");
  const layout = read("frontend/apps/mobile/app/_layout.tsx");
  assert.match(layout, /\{splashDone && sessionReady \? <AppUpdatePrompt \/> : null\}/);
  assert.match(layout, /\{splashDone && sessionReady \? <CoachTour \/> : null\}/);
  const store = read("frontend/apps/mobile/src/features/app-update/store.ts");
  assert.match(store, /from\("app_settings"\)\.select\("value"\)\.eq\("key", "app\.update"\)/, "the version comes from Admin Settings, not the bundle");
  assert.equal(JSON.parse(read("frontend/apps/mobile/package.json")).dependencies["expo-application"], "~58.1.2");
});

test("admins set it on the phone and on the website", () => {
  const screen = read("frontend/apps/mobile/app/admin/app-update.tsx");
  assert.match(screen, /<AdminGate capability="admin\.access">/);
  assert.match(screen, /export \{ RouteErrorBoundary as ErrorBoundary \}/);
  assert.match(screen, /staffRpc\("staff_setting_set", \{ p_key: "app\.update"/);
  assert.match(read("frontend/apps/mobile/app/admin/index.tsx"), /go\("\/admin\/app-update"\)/);
  const web = read("frontend/apps/admin/app/(protected)/settings/page.tsx");
  assert.match(web, /<h2>App updates<\/h2>/);
  assert.match(web, /name="min_version"/);
  assert.match(read("frontend/apps/admin/app/(protected)/settings/app-update-actions.ts"), /p_key: "app\.update"/);
  const account = read("frontend/apps/mobile/app/account.tsx");
  assert.match(account, /label="Check for updates"/);
  assert.match(account, /label="Take the app tour"/);
});

test("the pointing tour: real targets, fallbacks, shown once, placement", () => {
  const ids = TOURS.app.flatMap((step) => step.targets.map((target) => target.id));
  assert.deepEqual(ids, ["nav.pill", "nav.rail", "home.shortcuts", "nav.square", "nav.itan", "nav.discover", "nav.more", "home.mapai", "home.bell", "nav.me"]);
  assert.equal(TOUR_VERSION.app, 3, "the full-app guide (T142) is shown again once");
  const tabBar = read("frontend/apps/mobile/src/components/ui/tab-bar.tsx");
  for (const id of ['useTourTarget("nav.pill")', 'useTourTarget("nav.rail")', "id={`nav.${item.key}`}", 'id="nav.me"', 'id="nav.more"']) assert.ok(tabBar.includes(id), id);
  const home = read("frontend/apps/mobile/app/(tabs)/home/index.tsx");
  assert.ok(home.includes('<TourSpot id="home.bell">') && home.includes('<TourSpot id="home.mapai">'));
  const tourStore = read("frontend/apps/mobile/src/features/tour/store.ts");
  assert.match(tourStore, /void writeJson\(FILE, nextSeen\)/, "marked as seen the moment it starts");

  const screen = { width: 400, height: 800 };
  assert.equal(usableRect({ x: 10, y: 900, width: 50, height: 50 }, screen), null, "scrolled off screen: skipped");
  assert.equal(usableRect({ x: 10, y: 10, width: 0, height: 50 }, screen), null);
  assert.ok(usableRect({ x: 10, y: 700, width: 380, height: 60 }, screen));
  assert.equal(bubblePlacement({ x: 0, y: 720, width: 400, height: 60 }, screen, 150).side, "above", "the bottom bar gets its tip above");
  assert.equal(bubblePlacement({ x: 300, y: 40, width: 44, height: 44 }, screen, 150).side, "below", "the bell gets its tip below");
  assert.equal(bubblePlacement({ x: 0, y: 0, width: 80, height: 800 }, screen, 150).side, "right", "the side rail gets its tip beside it");
  assert.equal(arrowLeft({ x: 380, y: 0, width: 20, height: 20 }, 40, 340), 340 - 18 - 14, "arrow stays off the rounded corner");
});

test("app versions are automatic (semantic versioning) and app.json stays at the base version", async () => {
  const { nextVersion, latestReleased, parseSemver, bumpSemver } = await import("../apps/mobile/scripts/release-version.mjs");
  assert.equal(JSON.parse(read("frontend/apps/mobile/app.json")).expo.version, "1.0.0", "nobody raises app.json by hand");
  const tags = ["mobile-v1.0.0", "v0.9.0", "mobile-vbad", "release-2"];
  assert.deepEqual(latestReleased(tags), [1, 0, 0]);
  assert.equal(nextVersion({ tags, appVersion: "1.0.0" }), "1.0.1", "the next production build after 1.0.0");
  assert.equal(nextVersion({ tags: [...tags, "mobile-v1.0.9"], appVersion: "1.0.0", bump: "patch" }), "1.0.10", "numbers, not text");
  assert.equal(nextVersion({ tags: ["mobile-v1.0.9"], appVersion: "1.0.0", bump: "minor" }), "1.1.0");
  assert.equal(nextVersion({ tags: ["mobile-v1.4.2"], appVersion: "1.0.0", bump: "major" }), "2.0.0");
  assert.equal(nextVersion({ tags: [], appVersion: "1.0.0" }), "1.0.0", "the very first release uses app.json");
  assert.equal(nextVersion({ tags: ["mobile-v1.0.3"], appVersion: "2.0.0" }), "2.0.0", "a deliberately raised app.json starts a new line");
  assert.equal(nextVersion({ tags, appVersion: "1.0.0", explicit: "mobile-v1.3.0" }), "1.3.0", "a pushed release tag wins");
  assert.throws(() => nextVersion({ tags, appVersion: "1.0.0", bump: "huge" }), /patch, minor or major/);
  assert.throws(() => nextVersion({ tags, appVersion: "1.0.0", explicit: "1.0" }), /not a version/);
  assert.equal(parseSemver("01.0.0"), null, "no leading zeros (semver)");
  assert.deepEqual(bumpSemver([1, 2, 3], "minor"), [1, 3, 0]);

  const eas = JSON.parse(read("frontend/apps/mobile/eas.json"));
  assert.equal(eas.cli.appVersionSource, "remote", "EAS keeps the build number");
  assert.equal(eas.build.production.autoIncrement, true);
  for (const file of [".github/workflows/android-production.yml", ".github/workflows/android-release.yml"]) {
    const workflow = read(file);
    assert.match(workflow, /node scripts\/release-version\.mjs --bump "\$BUMP" --write/, file);
    assert.match(workflow, /git tag "\$TAG" "\$GITHUB_SHA"/, file);
    assert.match(workflow, /- patch\n\s+- minor\n\s+- major\n\s+default: patch/, file);
  }
  assert.match(read(".github/workflows/android-release.yml"), /--version "\$TAG_VERSION" --write/, "a pushed tag builds exactly that version");
});

// Owner brief (turn 114): the guide shows News, swiping, Radio and business
// pages with a moving hand; one sentence per tip; skip or go back; smooth loops.
test("the guide: animated hand previews, one sentence per tip, Back and Skip", () => {
  const previews = TOURS.app.filter((step) => step.preview).map((step) => step.preview.kind);
  assert.deepEqual(previews, ["swipe", "news", "chat", "radio", "business", "stores", "help", "settings"]);
  for (const step of TOURS.app) {
    for (const tip of step.preview ? [step.preview] : step.targets) {
      const sentences = tip.body.split(/[.!?](\s|$)/).filter((part) => part && part.trim()).length;
      assert.equal(sentences, 1, `one sentence: ${tip.body}`);
      assert.ok(tip.body.length <= 110, `short: ${tip.body}`);
    }
  }
  assert.match(TOURS.app.find((step) => step.preview?.kind === "business").preview.body, /Message[\s\S]*Directions/);
  assert.deepEqual(stepOrder(2, 1, 5), [2, 3, 4]);
  assert.deepEqual(stepOrder(2, -1, 5), [2, 1, 0]);

  const previewsSrc = read("frontend/apps/mobile/src/features/tour/previews.tsx");
  for (const kind of ["NewsPreview", "SwipePreview", "RadioPreview", "BusinessPreview"]) assert.ok(previewsSrc.includes(`function ${kind}(`), kind);
  assert.match(previewsSrc, /👆/, "a hand");
  assert.match(previewsSrc, /if \(reduce\) return undefined;[\s\S]*?while \(alive\)/, "loops, except with reduce motion");
  assert.match(previewsSrc, /useNativeDriver: true/);
  assert.ok(!/useNativeDriver: false/.test(previewsSrc), "only native-driver animations (smooth on low-end phones)");
  assert.match(previewsSrc, /STATIONS\.map/, "the real station names");

  const overlay = read("frontend/apps/mobile/src/features/tour/coach-tour.tsx");
  assert.match(overlay, /<Button label="Back"/);
  assert.match(overlay, /<Button label="Skip"/);
  assert.match(overlay, /stepOrder\(active\.index, active\.dir, steps\.length\)/);
  assert.match(overlay, /<TourPreviewView key=\{shown\.preview\.kind\}/);
  assert.match(read("frontend/apps/mobile/src/features/tour/store.ts"), /back: \(\) => \{/);
});

test("business pages have Message (chat with the owner) and Directions (Ably)", () => {
  const page = read("frontend/apps/mobile/app/business/[slug].tsx");
  assert.match(page, /<Button label="Message"/);
  assert.match(page, /<Button label="Directions"/);
  assert.match(page, /const canMessage = extras\.data\?\.claimed === true;/);
  assert.match(page, /await openBusinessChat\(b\.slug\)/);
  assert.match(page, /pathname: "\/map-ai", params: \{ to:/);
  assert.match(read("frontend/apps/mobile/src/features/chat/api.ts"), /call<string>\("business_open_chat", \{ p_slug: slug \}\)/);
  const mapAi = read("frontend/apps/mobile/app/map-ai/index.tsx");
  assert.match(mapAi, /setGoal\(\{ kind: "place", label, \.\.\.point \}\);\s*setTimeout\(\(\) => sendRef\.current\(`How do I get to \$\{label\}\?`\), 0\);/);
  assert.match(read("backend/supabase/migrations/20270120090000_business_open_chat.sql"), /return public\.chat_open_dm\(v_owner\);/);
});
