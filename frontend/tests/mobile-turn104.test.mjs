import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

const root = fileURLToPath(new URL("../apps/", import.meta.url));
const read = (p) => readFileSync(root + p, "utf8");

test("admin mode: no step-up at all; older builds that still ask get an instant yes (owner, 2026-12-15)", () => {
  const route = read("main/app/api/mobile/admin/route.ts");
  assert.doesNotMatch(route, /update_app|stepUpClient|checkStepUp/);
  assert.ok(route.indexOf('action === "admin.step-up"') < route.indexOf("runWithStaffToken(token"));
  const api = read("mobile/src/features/admin/api.ts");
  assert.doesNotMatch(api, /STEP_UP_CLIENT|useStepUp|StepUpRequired/);
});

test("admin mode: queued changes remain unconfirmed after provider failures, without a step-up", () => {
  const api = read("mobile/src/features/admin/api.ts");
  assert.match(api, /if \(response\.status >= 500 \|\| !response\.data\) return "network";/);
  assert.match(api, /body: \{ \.\.\.item\.args, action: item\.name, operationId: item\.id \}/);
});

test("home masthead: no glass pills behind the top icons or shortcuts", () => {
  const home = read("mobile/app/(tabs)/home/index.tsx");
  assert.ok(!home.includes('tone="glass"'), "the bell has no frosted circle");
  assert.match(home, /tone="bare"/);
  const styles = home.slice(home.indexOf("StyleSheet.create"));
  for (const name of ["avatarButton", "guest", "shortcut"]) {
    const rule = new RegExp(`\\n  ${name}: \\{[^}]*\\}`).exec(styles)?.[0] ?? "";
    assert.ok(rule, `${name} style exists`);
    assert.ok(!/rgba\(255,255,255/.test(rule), `${name} has no translucent white fill or ring`);
  }
  assert.match(read("mobile/src/components/ui/icon-button.tsx"), /tone === "bare" \? "transparent"/);
});

test("AI status text rotates and fades instead of a fixed 'thinking' line", () => {
  const web = read("main/components/rotating-status.tsx");
  assert.match(web, /export const ADMIN_AI_STATUSES/);
  assert.match(web, /export function RotatingStatus/);
  assert.match(read("mobile/src/components/ui/rotating-status.tsx"), /export function RotatingStatus/);
  assert.match(read("main/app/map/map-assistant.tsx"), /<RotatingStatus/);
  assert.match(read("mobile/app/map-ai/index.tsx"), /<RotatingStatus/);
  assert.match(read("mobile/app/admin/ai.tsx"), /<RotatingStatus/);
  const pending = read("admin/components/ai-pending-status.tsx");
  assert.match(pending, /useFormStatus\(\)/);
  assert.match(pending, /phrases=\{ADMIN_AI_STATUSES\}/);
  assert.match(read("admin/app/(protected)/ai-chat/page.tsx"), /<AiPendingStatus className="ui-meta" \/>/);
});
