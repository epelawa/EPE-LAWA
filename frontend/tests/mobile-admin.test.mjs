import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { clock, formatBytes, linkText, nearCutOff } from "../apps/mobile/src/features/admin/live/studio-core.ts";
import { parseWhepEvent, whepHtml, whepUrlFromIframe } from "../apps/mobile/src/features/live/whep-page.ts";
import { commandScript, parseStudioEvent, studioHtml } from "../apps/mobile/src/features/admin/live/studio-page.ts";
import { MOBILE_ADMIN_ACTIONS, capabilityFor, cleanAppLink } from "../apps/main/lib/mobile-admin.ts";

const root = fileURLToPath(new URL("../apps/", import.meta.url));
const read = (path) => readFileSync(root + path, "utf8");
const INPUT = "0123456789abcdef0123456789abcdef";
const IFRAME = `https://customer-abc123.cloudflarestream.com/${INPUT}/iframe`;

test("live studio helpers: clock, sizes, cut-off warning and link text", () => {
  assert.equal(clock(0), "0:00");
  assert.equal(clock(65), "1:05");
  assert.equal(clock(3725), "1:02:05");
  assert.equal(formatBytes(2048), "2 KB");
  assert.equal(formatBytes(5 * 1024 * 1024), "5.0 MB");
  assert.equal(nearCutOff(86 * 60, 90 * 60), true);
  assert.equal(nearCutOff(10 * 60, 90 * 60), false);
  assert.equal(linkText("idle", null), null);
  assert.match(linkText("connected", 1500), /1\.5 Mbps/);
  assert.match(linkText("failed", null), /Reconnect/);
});

test("camera broadcasts play over WHEP in the app (never the Stream Player that says 'Stream has not started yet')", () => {
  assert.equal(whepUrlFromIframe(IFRAME), `https://customer-abc123.cloudflarestream.com/${INPUT}/webRTC/play`);
  assert.equal(whepUrlFromIframe("https://evil.example/x/iframe"), null);
  assert.equal(whepUrlFromIframe(null), null);
  const html = whepHtml(`https://customer-abc123.cloudflarestream.com/${INPUT}/webRTC/play`, true);
  assert.match(html, /recvonly/);
  assert.match(html, /application\/sdp/);
  assert.match(html, /"muted":true/);
  assert.deepEqual(parseWhepEvent(JSON.stringify({ type: "state", state: "playing" })), { type: "state", state: "playing" });
  assert.equal(parseWhepEvent("not json"), null);
  const player = read("mobile/src/features/live/live-player.tsx");
  assert.match(player, /whepHtml\(url, muted\)/);
  assert.match(player, /mediaCapturePermissionGrantType="deny"/);
  assert.match(read("mobile/src/features/live/replays.tsx"), /return null/);
  assert.match(html, /Portrait fullscreen/);
  assert.match(html, /Landscape fullscreen/);
});

test("the in-app studio uses only the back camera and talks to React Native through JSON messages", () => {
  const html = studioHtml();
  assert.match(html, /environment/);
  assert.doesNotMatch(html, /facingMode:\s*"user"|facingMode:\s*\{\s*ideal:\s*"user"/);
  const script = commandScript({ type: "mic", on: false });
  assert.match(script, /^window\.__studio && window\.__studio\(/);
  assert.deepEqual(JSON.parse(JSON.parse(script.slice(script.indexOf("(") + 1, script.lastIndexOf(")")))), { type: "mic", on: false });
  assert.equal(parseStudioEvent("{"), null);
  const screen = read("mobile/app/admin/live.tsx");
  assert.match(screen, /PermissionsAndroid\.PERMISSIONS\.CAMERA/);
  assert.match(screen, /PermissionsAndroid\.PERMISSIONS\.RECORD_AUDIO/);
  assert.match(screen, /usePreventRemove/);
  assert.match(screen, /activateKeepAwakeAsync/);
  assert.match(screen, /AdminGate capability="admin\.access"/);
});

test("admin mode starts on the member side and is switched from Account", () => {
  const mode = read("mobile/src/features/admin/mode.ts");
  assert.match(mode, /startInAdmin: false/);
  assert.match(mode, /has_capability/);
  const account = read("mobile/app/account.tsx");
  assert.match(account, /adminAccess === "yes"/);
  assert.match(account, /label="Switch to admin"/);
  assert.match(account, /label="Open in admin mode"/);
  const layout = read("mobile/app/_layout.tsx");
  assert.match(layout, /<AdminLaunch \/>/);
  assert.match(layout, /name="admin"/);
});

test("every admin screen is gated, has an error boundary and the dashboard's routes exist", () => {
  const dir = root + "mobile/app/admin/";
  const files = [...readdirSync(dir).filter((f) => f.endsWith(".tsx")).map((f) => f), ...readdirSync(dir + "support").map((f) => `support/${f}`)];
  for (const file of files) {
    const source = readFileSync(dir + file, "utf8");
    assert.match(source, /ErrorBoundary/, file);
    if (file !== "_layout.tsx") assert.match(source, /<AdminGate( capability="[a-z.]+")?>/, file);
  }
  const home = read("mobile/app/admin/index.tsx");
  for (const [, route] of home.matchAll(/go\("\/admin\/([a-z-]+)"\)/g)) {
    assert.ok(existsSync(`${dir}${route}.tsx`) || existsSync(`${dir}${route}/index.tsx`), route);
  }
});

test("mobile admin API: bearer token, admin access re-checked, unchanged website actions, safe alert links", () => {
  assert.ok(MOBILE_ADMIN_ACTIONS.includes("live.whip"));
  assert.ok(MOBILE_ADMIN_ACTIONS.includes("alerts.send"));
  assert.equal(cleanAppLink("/news/abc"), "/news/abc");
  assert.equal(cleanAppLink("https://epelawa.com/live?x=1"), "/live?x=1");
  assert.equal(cleanAppLink("//evil.example"), undefined);
  assert.equal(cleanAppLink("https://evil.example/x"), undefined);
  assert.equal(cleanAppLink("javascript:alert(1)"), undefined);
  const route = read("main/app/api/mobile/admin/route.ts");
  assert.match(route, /checkAdminAccessForToken\(token\)/);
  assert.match(route, /runWithStaffToken\(token/);
  assert.match(route, /"cache-control": "no-store"/);
  assert.match(route, /allowedFor\(action as MobileAdminAction, body\)/);
  assert.equal(capabilityFor("web.run"), "per-action", "website actions are checked against their own capabilities");
  assert.equal(capabilityFor("danger.data"), "owner");
  assert.equal(capabilityFor("alerts.send"), "admin.access", "alerts follow the website's Broadcast desk: owner and Super admins");
  assert.equal(capabilityFor("support.reply"), "moderation.review");
  assert.equal(capabilityFor("live.go"), "admin.access");
});

test("roles: each staff member sees only their own admin tools, in the app and on the website", () => {
  const mode = read("mobile/src/features/admin/mode.ts");
  assert.match(mode, /staff_my_capabilities/);
  assert.match(mode, /capabilities\["admin\.access"\] === true \|\| capabilities\[capability\] === true/);
  // A check still running for one member is never handed to, or saved for, the next one.
  assert.match(mode, /if \(inFlight\?\.userId === userId\) return await inFlight\.promise;/);
  assert.match(mode, /if \(currentMember !== userId\) return false;/);
  // An open admin screen re-asks once the answer is older than the recheck interval.
  assert.match(read("mobile/src/features/admin/ui.tsx"), /setChecking\(false\);\n      void useAdminMode\.getState\(\)\.check\(userId\);/);
  for (const file of ["staff.tsx", "danger.tsx"]) assert.match(read(`mobile/app/admin/${file}`), /AdminGate capability="staff\.roles\.manage"/, file);
  for (const file of ["members.tsx", "alerts.tsx"]) assert.match(read(`mobile/app/admin/${file}`), /AdminGate capability="admin\.access"/, file);
  assert.match(read("mobile/app/admin/members.tsx"), /staff_member_elevate/);
  assert.match(read("mobile/app/admin/staff.tsx"), /staff_member_demote/);
  assert.match(read("admin/proxy.ts"), /x-epe-lawa-admin-route/);
});

test("admin decisions made offline are kept on the phone and sent when back online", () => {
  const queue = read("mobile/src/features/admin/offline-queue.ts");
  assert.match(queue, /onlineManager\.subscribe/);
  assert.match(queue, /readAdminQueue|writeAdminQueue/);
  assert.doesNotMatch(queue, /admin_danger|staff_member_|admin_member_delete|alerts\.send|live\./);
  const api = read("mobile/src/features/admin/api.ts");
  assert.match(api, /QUEUEABLE_RPCS\.has\(name\)/);
});

test("offline admin changes are bound to the staff account and uncertain writes require review", () => {
  const queue = read("mobile/src/features/admin/offline-queue.ts");
  const core = read("mobile/src/features/admin/offline-queue-core.ts");
  const storage = read("mobile/src/features/admin/offline-queue-storage.ts");
  assert.match(core, /owner: string; state:/);
  assert.match(storage, /admin-offline-queue\.v3/);
  assert.match(storage, /state: "uncertain"/);
  assert.match(core, /item\.owner === userId && item\.state === "queued"/);
  assert.match(queue, /\(await sessionUserId\(\)\) !== item\.owner/);
  assert.match(read("mobile/src/features/admin/api.ts"), /session\.user\.id !== item\.owner/);
  assert.match(core, /if \(!owner \|\| !UUID\.test\(owner\)\) return false;/);
  assert.match(read("mobile/app/admin/index.tsx"), /I checked; remove reminder/);
});

test("the website studio has no encoder option and opens the back camera by default", () => {
  const live = "admin/app/(protected)/live/";
  assert.equal(existsSync(root + live + "ingest-reveal.tsx"), false);
  for (const file of ["page.tsx", "studio.tsx"]) assert.doesNotMatch(read(live + file), /OBS|Larix|RTMPS/, file);
  assert.match(read(live + "studio-media.ts"), /environment/);
});
