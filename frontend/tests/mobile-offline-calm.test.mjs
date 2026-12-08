import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const mobile = (path) => readFileSync(new URL(`../apps/mobile/${path}`, import.meta.url), "utf8");

test("one steadied connection status ignores a weak signal's flicker", () => {
  const source = mobile("src/lib/connection.ts");
  assert.match(source, /OFFLINE_AFTER_MS/);
  assert.match(source, /ONLINE_AFTER_MS/);
  assert.match(source, /"online" \| "connecting" \| "offline"/);
  assert.match(source, /export function onReconnect/);
  assert.match(source, /export function useConnection/);
});

test("the offline indicator is a small bottom capsule, not a bar over the screen", () => {
  const source = mobile("src/components/ui/offline-banner.tsx");
  assert.match(source, /useConnection\(\)/);
  assert.match(source, /bottom/);
  assert.match(source, /radius\.pill/);
  assert.match(source, /pointerEvents="none"/);
  assert.match(source, /Connecting…/);
  assert.match(source, /Back online/);
  assert.match(source, /TAB_BAR_HEIGHT/);
  assert.match(source, /miniHidden/);
  assert.doesNotMatch(source, /insets\.top|top: 0/);
  assert.doesNotMatch(source, /Animated\.spring|Easing\.bounce|elastic/);
});

test("opening a chat offline waits calmly instead of looping through errors", () => {
  const screen = mobile("app/chats/[id].tsx");
  // Reload once per real reconnection, never on each raw NetInfo flip.
  assert.match(screen, /onReconnect\(/);
  assert.doesNotMatch(screen, /onlineManager/);
  assert.match(screen, /useConnection\(\)/);
  // No loads, watchdog timeouts or "earlier messages" failures while offline.
  assert.match(screen, /connectionSnapshot\(\)\.status !== "online"/);
  assert.match(screen, /if \(loaded \|\| loadError \|\| waiting\) return;/);
  assert.match(screen, /olderRetryAt/);
  assert.match(screen, /Earlier messages load when you're back online/);
  // A calm note with no cache, and the status lives in the header line.
  assert.match(screen, /loaded \|\| waitingOffline \? null/);
  assert.match(screen, /You're offline/);
  assert.match(screen, /Waiting for network…/);
  // Messages written offline wait and go out on reconnection.
  assert.match(screen, /if \(mustWait\(\)\) \{ queued\.current\.push\(job\); return; \}/);
  assert.match(screen, /onReconnect\(\(\) => flushRef\.current\(\)\)/);
});

test("an empty chat list offline says so instead of an endless skeleton", () => {
  const square = mobile("app/(tabs)/square/index.tsx");
  assert.match(square, /inbox\.isPending && inbox\.fetchStatus === "paused"/);
});
