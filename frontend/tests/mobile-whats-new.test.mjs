import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const mobile = (path) => readFileSync(new URL(`../apps/mobile/${path}`, import.meta.url), "utf8");

test("What's New opens only after the splash has finished, on a clear Home", () => {
  const sheet = mobile("src/features/library/whats-new.tsx");
  // The splash flag is set by the root layout when the animated splash's exit has completed.
  assert.match(mobile("app/_layout.tsx"), /setSplashDone\(true\);\s+useLaunch\.getState\(\)\.finishSplash\(\);/);
  assert.match(mobile("src/lib/launch.ts"), /finishSplash: \(\) => set\(\{ splashDone: true \}\)/);
  assert.match(sheet, /const clear = splashDone && onHome && !locked && \(updateChecked \|\| updateWaitOver\) && !updateShowing && !notificationsShowing && !tourShowing;/);
  assert.match(sheet, /if \(!clear\) return;/);
  // An update popup takes priority; What's New steps aside rather than stacking.
  assert.match(sheet, /const visible = open && !updateShowing;/);
  assert.match(sheet, /<Sheet visible=\{visible\}/);
  // The one-time tour never starts over What's New.
  assert.match(mobile("src/features/tour/coach-tour.tsx"), /updateShowing \|\| whatsNewOpen\) return;/);
  // Approved note content is shown once, not repeated for unchanged builds.
  assert.match(sheet, /seen === NOTES_KEY/);
  assert.match(sheet, /seen === null && !hasHistory/);
});

test("What's New lists members' changes only, never admin or newsroom tools", () => {
  const sheet = mobile("src/features/library/whats-new.tsx");
  const manifest = mobile("src/features/library/release-notes.ts");
  const list = manifest.slice(manifest.indexOf("export const LEGACY_NOTES"), manifest.indexOf("export const NEXT_RELEASE_NOTES"));
  for (const title of ["Your arrow leads the way", "Read your chats with no data", "Hold a message for the full menu", "See when they read your last message", "The radio tells you what's next"]) {
    assert.ok(list.includes(title), title);
  }
  assert.doesNotMatch(list, /admin|Admin|newsroom|Newsroom|draft|upload|staff|blocked word|Blocked word/);
});
