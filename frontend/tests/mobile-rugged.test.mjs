import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

const root = fileURLToPath(new URL("../apps/mobile/", import.meta.url));
const read = (p) => readFileSync(root + p, "utf8");

function routes(dir) {
  return readdirSync(root + dir).flatMap((name) => {
    const rel = join(dir, name);
    if (statSync(root + rel).isDirectory()) return routes(rel);
    return name.endsWith(".tsx") && !name.startsWith("_") && name !== "+not-found.tsx" && name !== "+native-intent.tsx" ? [rel] : [];
  });
}

test("every screen has its own error boundary", () => {
  for (const route of routes("app")) {
    assert.match(read(route), /ErrorBoundary/, `${route} has no route ErrorBoundary`);
  }
});

test("startup can never hang: deadlines and a watchdog", () => {
  const layout = read("app/_layout.tsx");
  assert.match(layout, /LAUNCH_WATCHDOG_MS = 7000/);
  assert.match(layout, /withTimeout\(restoreOfflineCache\(queryClient, restore\.signal\), 2500, false\)/);
  assert.match(layout, /restore\.abort\(\)/);
  assert.match(layout, /setNavigationReady\(navigatorMounted\)/);
  assert.match(layout, /installCrashGuard\(\)/);
  const auth = read("src/stores/auth.ts");
  assert.match(auth, /withTimeout\(db\.auth\.getSession\(\)/);
});

test("notification taps are de-duplicated and queued until the navigator exists", () => {
  const push = read("src/hooks/use-push-registration.ts");
  assert.match(push, /navigateWhenReady\(route, `notification:/);
  assert.ok(!/router\.push/.test(push), "never navigate directly from a notification callback");
  const queue = read("src/lib/pending-navigation.ts");
  assert.match(queue, /seen\.has\(key\)/);
  assert.match(queue, /if \(ready\) push\(route\);\s*else pending = route;/);
});
