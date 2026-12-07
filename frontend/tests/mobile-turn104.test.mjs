import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

const root = fileURLToPath(new URL("../apps/", import.meta.url));
const read = (p) => readFileSync(root + p, "utf8");

test("admin mode: builds made before step-up are told to update, not asked to confirm", () => {
  const route = read("main/app/api/mobile/admin/route.ts");
  assert.match(route, /step === "missing" && !stepUpToken && body\.stepUpClient !== 1/);
  assert.match(route, /reason: "update_app"/);
  // The check itself is unchanged: no token still means no admin work.
  assert.ok(route.indexOf('reason: "update_app"') < route.indexOf("runWithStaffToken(token"));
  const api = read("mobile/src/features/admin/api.ts");
  assert.equal([...api.matchAll(/stepUpClient: STEP_UP_CLIENT/g)].length, 3, "step-up, actions and queued actions all say the build knows step-up");
});

test("admin mode: a lapsed step-up shows the confirm panel, keeps queued changes and never shows the raw server line", () => {
  const api = read("mobile/src/features/admin/api.ts");
  assert.match(api, /if \(error instanceof StepUpRequired\) return "Admin mode timed out\. Enter your password to carry on\.";/);
  assert.match(api, /if \(response\.data\?\.stepUpRequired === true\) \{\s+\/\/[^\n]*\n\s+await useStepUp\.getState\(\)\.clear\(\);\s+return "network";/);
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
