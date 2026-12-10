import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
const actions = read("frontend/apps/main/lib/mobile-web-actions.ts");
const route = read("frontend/apps/main/app/api/mobile/admin/route.ts");
const views = read("frontend/apps/main/lib/mobile-admin.ts");
const tools = read("frontend/apps/mobile/src/features/admin/tools.ts");
const desk = read("frontend/apps/mobile/app/admin/ai-desk.tsx");
const settings = read("frontend/apps/mobile/app/admin/settings.tsx");
const broadcasters = read("frontend/apps/mobile/app/admin/broadcasters.tsx");
const deskView = read("frontend/apps/main/lib/mobile-ai-desk.ts");
const aiActions = read("frontend/apps/admin/lib/ai-actions.ts");

test("the app has the website's AI Scheduler: Run now, provider keys with on/off, models, schedules and Needs you", () => {
  for (const name of ["ai.run-now", "ai.settings-save", "ai.schedules-save", "ai.models-save", "ai.key-save", "ai.key-remove", "ai.provider-toggle", "ai.escalation-resolve", "ai.reply-approve"]) {
    assert.match(actions, new RegExp(`"${name.replace(".", "\\.")}": \\{[^\\n]*caps: "full"`), `${name} is registered for the owner and Super admins only`);
    assert.match(desk, new RegExp(`run\\("${name.replace(".", "\\.")}"`), `${name} is used by the AI desk screen`);
  }
  assert.match(desk, /<AdminGate capability="admin\.access">/);
  assert.match(desk, /export \{ RouteErrorBoundary as ErrorBoundary \}/);
  // A run started from the phone opens its live view; the list refreshes itself while something runs.
  assert.match(route, /\/ai-processes\\\/runs\\\/|ai-processes\/runs/);
  assert.match(desk, /refetchInterval: \(query\) => \(query\.state\.data\?\.runs\.some\(\(run\) => run\.live\) \? 5000 : false\)/);
  assert.match(desk, /webView<RunDetail>\("view\.ai-run", \{ id \}\)/);
});

test("provider keys are typed hidden, cleared after sending and never sent back to the phone", () => {
  assert.match(desk, /secureTextEntry/);
  assert.match(desk, /setTyped\(\(current\) => \(\{ \.\.\.current, \[provider\.id\]: "" \}\)\)/);
  assert.doesNotMatch(deskView, /api_key|decrypt|secret_value|keyValue/i, "the desk view reports key status only");
  assert.match(deskView, /savedAt: info\?\.savedAt \?\? null, readable:/);
});

test("the app's website actions run as the signed-in app user, not the website cookie", () => {
  assert.match(aiActions, /const appUser = scopedStaffUserId\(\);/);
  assert.match(aiActions, /appUser \? \{ user: \{ id: appUser \} \} : readAdminSessionFromCookies/);
});

test("the website's settings are on the phone: maintenance, what is switched on, scheduled jobs and owner authority", () => {
  assert.match(actions, /"settings\.maintenance": \{[^\n]*setMaintenance, caps: "full", call: "form"/);
  assert.match(actions, /"settings\.owner-authority": \{[^\n]*restoreOwnerAuthority, caps: "full", call: "none"/);
  assert.match(route, /name === "settings\.owner-authority"/);
  assert.match(settings, /run\("settings\.maintenance", \{ enabled: on \? "true" : "false", revision: String\(state\.revision\)/);
  assert.match(settings, /\{data\.owner \? <OwnerAuthority \/> : null\}/);
  assert.match(deskView, /db\.rpc\("staff_roles_authorized"\)/);
  // Names only: setting values never leave the server.
  assert.match(deskView, /missing: tile\.missing/);
  assert.doesNotMatch(deskView, /process\.env\[/);
  for (const view of ["view.ai-desk", "view.ai-run", "view.settings"]) assert.match(views, new RegExp(`"${view.replace(".", "\\.")}"`));
});

test("Broadcasters (DJs and presenters) can be added, edited, published and retired from the app", () => {
  assert.match(actions, /"broadcasters\.save": \{[^\n]*saveBroadcaster, caps: \["radio\.manage"\], call: "form"/);
  assert.match(actions, /"broadcasters\.status": \{[^\n]*setBroadcasterStatus, caps: \["radio\.manage"\], call: "form"/);
  assert.match(broadcasters, /<AdminGate capability="radio\.manage">/);
  assert.match(broadcasters, /photoFields\("photo_file", photo\)/, "photos travel like the website's upload field");
  // A status change resends the whole profile so nothing is wiped.
  assert.match(broadcasters, /function statusFields\(row: Broadcaster, status: Status\) \{\n  return \{ id: row\.id, status, revision: row\.revision, name: row\.name, role: row\.role, highlights: row\.highlights \?\? "", photo_key: row\.photo_key \?\? "", photo_alt: row\.photo_alt \?\? "", sort_order: row\.sort_order \};/);
  assert.match(broadcasters, /export \{ RouteErrorBoundary as ErrorBoundary \}/);
});

test("the new desks are listed under admin tools with the website's capability", () => {
  assert.match(tools, /href: "\/ai-scheduler", screen: "\/admin\/ai-desk"/);
  assert.match(tools, /href: "\/ai-chat", screen: "\/admin\/ai"/);
  assert.match(tools, /href: "\/settings", screen: "\/admin\/settings"/);
  assert.match(tools, /href: "\/broadcasters", screen: "\/admin\/broadcasters"[^\n]*capability: "radio\.manage"/);
});
