import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../apps/mobile/${path}`, import.meta.url), "utf8");

test("mobile communication administration uses the existing full-admin RPCs and is linked from settings", () => {
  const screen = read("app/admin/communication.tsx");
  assert.match(screen, /staff_full_admin/);
  assert.match(screen, /member_communication_admin_get/);
  assert.match(screen, /member_communication_admin_update/);
  assert.match(screen, /communicationAdminPayload/);
  assert.match(screen, /<AdminGate>/);
  assert.match(screen, /RouteErrorBoundary as ErrorBoundary/);
  assert.match(read("app/admin/settings.tsx"), /router\.push\("\/admin\/communication"/);
});

test("member birthday email switch remains usable when a saved date is cleared", () => {
  assert.match(read("app/communication-preferences.tsx"), /birthdayEmailSwitchDisabled\(month, day, birthdayEmails\)/);
});
