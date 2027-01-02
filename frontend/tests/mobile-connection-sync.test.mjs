import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../apps/", import.meta.url));
const read = (path) => readFileSync(root + path, "utf8");

test("mobile diagnostics includes the connection and sync panel", () => {
  const diagnostics = read("mobile/app/diagnostics.tsx");
  const panel = read("mobile/src/features/settings/connection-sync.tsx");
  assert.match(diagnostics, /ConnectionSyncPanel/);
  assert.match(panel, /useConnection/);
  assert.match(panel, /Connection & sync/);
  assert.match(panel, /Last confirmed offline write/);
  assert.match(panel, /this session/);
});

test("sync retry uses only the current account's sendable queue", () => {
  const panel = read("mobile/src/features/settings/connection-sync.tsx");
  assert.match(panel, /sendableFor\(items, userId\)/);
  assert.match(panel, /uncertainFor\(items, userId\)/);
  assert.match(panel, /pending === 0/);
  assert.match(panel, /status !== "online"/);
  assert.match(panel, /useOfflineQueue\.getState\(\)\.flush/);
  assert.doesNotMatch(panel, /acknowledge/);
  assert.match(panel, /never replayed automatically/);
});
