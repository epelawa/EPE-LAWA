import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const {
  compareManagedContentVersions,
  managedContentAudienceEligible,
  managedContentPlatformEligible,
  managedContentVersionEligible,
  managedContentVideoEmbedUrl,
  parseManagedContentForm,
} = await import("../packages/managed-content/src/index.ts");

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("managed content platform, audience and numeric version eligibility are explicit", () => {
  assert.equal(managedContentPlatformEligible(null, "android"), true);
  assert.equal(managedContentPlatformEligible([], "ios"), true);
  assert.equal(managedContentPlatformEligible(["web"], "android"), false);
  assert.equal(managedContentPlatformEligible(["android", "ios"], "android"), true);
  assert.equal(managedContentPlatformEligible("android", "android"), false);
  assert.equal(managedContentAudienceEligible(["everyone"], false), true);
  assert.equal(managedContentAudienceEligible(["members"], false), false);
  assert.equal(managedContentAudienceEligible(["members"], true), true);
  assert.equal(managedContentAudienceEligible(["staff"], true), false);
  assert.equal(compareManagedContentVersions("1.10.0", "1.9.9"), 1);
  assert.equal(managedContentVersionEligible("1.10.0", "1.9.0", "1.8.0"), true);
  assert.equal(managedContentVersionEligible("1.8.0", "1.9.0", null), false);
  assert.equal(managedContentVersionEligible("1.8.0", null, "1.9.0"), false);
});

test("managed content forms ignore empty actions and video URLs stay approved", () => {
  const payload = parseManagedContentForm({
    get(key) {
      return { kind: "update", slug: "spring-update", title: "Spring update", action: "{}", platform: "android,ios", audience: "everyone" }[key];
    },
  });
  assert.equal(payload.action, undefined);
  assert.deepEqual(payload.platform, ["android", "ios"]);
  assert.equal(managedContentVideoEmbedUrl("https://www.youtube.com/watch?v=abc_123"), "https://www.youtube.com/embed/abc_123");
  assert.equal(managedContentVideoEmbedUrl("https://youtu.be/abc_123"), "https://www.youtube.com/embed/abc_123");
  assert.equal(managedContentVideoEmbedUrl("https://player.vimeo.com/video/12345"), "https://player.vimeo.com/video/12345");
  assert.equal(managedContentVideoEmbedUrl("https://epelawa.com/media/managed-content/demo.mp4"), "https://epelawa.com/media/managed-content/demo.mp4");
  assert.equal(managedContentVideoEmbedUrl("javascript:alert(1)"), null);
  assert.equal(managedContentVideoEmbedUrl("https://example.com/video.mp4"), null);
});

test("mobile managed content is wired without putting member rows in the public cache", () => {
  const api = read("frontend/apps/mobile/src/features/managed-content/api.ts");
  const hooks = read("frontend/apps/mobile/src/features/managed-content/hooks.ts");
  const components = read("frontend/apps/mobile/src/features/managed-content/components.tsx");
  assert.match(api, /row\.visibility !== "public"/);
  assert.match(api, /row\.audience\.includes\("everyone"\)/);
  assert.match(api, /managedContentVersionEligible/);
  assert.match(api, /managed_content_mark_state/);
  assert.match(api, /managed_content_state_get/);
  assert.match(hooks, /Platform\.OS === "ios"/);
  assert.match(hooks, /APP_VERSION/);
  assert.match(components, /useVideoPlayer/);
  assert.ok(read("frontend/apps/mobile/app/tours.tsx").includes("ManagedContentScreen"));
  assert.ok(read("frontend/apps/mobile/app/announcements.tsx").includes("ManagedContentScreen"));
  assert.match(read("frontend/apps/mobile/app/whats-new.tsx"), /Release history/);
  assert.match(read("frontend/apps/mobile/app/(tabs)/home/index.tsx"), /ManagedAnnouncementBanner/);
});

test("managed tours use the existing coach and sync their state", () => {
  const screen = read("frontend/apps/mobile/src/features/managed-content/screen.tsx");
  const coach = read("frontend/apps/mobile/src/features/tour/coach-tour.tsx");
  const store = read("frontend/apps/mobile/src/features/tour/store.ts");
  assert.match(screen, /Start guided tour/);
  assert.match(screen, /startManaged/);
  assert.match(screen, /markManagedContentState/);
  assert.match(coach, /kind: "text"/);
  assert.match(store, /startManaged/);
  assert.match(store, /active\.onState\?\.\(status\)/);
});

test("web managed content detail syncs read state and tours use an explicit player", () => {
  const components = read("frontend/apps/main/modules/managed-content/components.tsx");
  const sync = read("frontend/apps/main/modules/managed-content/state-sync.tsx");
  const player = read("frontend/apps/main/modules/managed-content/managed-tour-player.tsx");
  assert.match(components, /ManagedContentStateSync/);
  assert.match(components, /ManagedTourPlayer/);
  assert.match(sync, /managed_content_state_get/);
  assert.match(sync, /managed_content_mark_state/);
  assert.match(sync, /if \(kind === "tour"\) return/);
  assert.match(sync, /p_state: "read"/);
  for (const piece of ["Start guided tour", "Resume guided tour", "Replay guided tour", "Skip tour", "Finish", "managed_content_mark_state", "localStorage"]) {
    assert.ok(player.includes(piece), `web tour player lost ${piece}`);
  }
});
