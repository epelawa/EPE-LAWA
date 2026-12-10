// Admin in the app: the app runs the website's own admin actions through
// /api/mobile/admin (web.run). These checks keep the three sides in step:
// the registry points at real website actions, every app screen only calls
// registered actions, and outcomes become readable sentences.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => readFileSync(path.join(root, rel), "utf8");
const registry = read("frontend/apps/main/lib/mobile-web-actions.ts");

/** name -> { file, fn, caps } parsed from the registry source. */
function entries() {
  const loaders = new Map();
  for (const [, alias, rel] of registry.matchAll(/const (\w+) = \(\) => import\("([^"]+)"\);/g)) loaders.set(alias, rel);
  const out = new Map();
  for (const [, name, body] of registry.matchAll(/^\s+"([a-z]+\.[a-z-]+)": \{ (load: .+?) \},?$/gm)) {
    let rel;
    let fn;
    const viaAlias = /load: async \(\) => \(await (\w+)\(\)\)\.(\w+)/.exec(body);
    const inline = /load: async \(\) => \(await import\("([^"]+)"\)\)\.(\w+)/.exec(body);
    if (viaAlias) { rel = loaders.get(viaAlias[1]); fn = viaAlias[2]; } else if (inline) { rel = inline[1]; fn = inline[2]; }
    const caps = /caps: ("full"|[A-Z_]+|\[[^\]]*\])/.exec(body)?.[1];
    const call = /call: "(\w+)"/.exec(body)?.[1];
    out.set(name, { rel, fn, caps, call });
  }
  return out;
}

test("every registered app action is a real exported website server action", () => {
  const list = entries();
  assert.ok(list.size >= 55, `expected the full tool set, found ${list.size}`);
  for (const [name, { rel, fn, caps, call }] of list) {
    assert.ok(rel && fn, `${name}: loader not understood`);
    assert.ok(caps, `${name}: needs capabilities`);
    assert.ok(call, `${name}: needs a call style`);
    const file = path.join(root, "frontend/apps/main/lib", `${rel}.ts`);
    const source = readFileSync(file, "utf8");
    assert.match(source, /^"use server";/m, `${name}: ${rel} must be a server-action module`);
    assert.match(source, new RegExp(`export async function ${fn}\\(`), `${name}: ${fn} is not exported by ${rel}`);
    if (call === "state") assert.match(source, new RegExp(`export async function ${fn}\\(_?[a-z]*: [A-Za-z]+, `, "i"), `${name}: ${fn} must take (previousState, form)`);
  }
});

test("every app screen calls only registered actions, and the route gates web.run per action", () => {
  const list = entries();
  const dir = path.join(root, "frontend/apps/mobile/app/admin");
  const used = new Set();
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".tsx"))) {
    const source = readFileSync(path.join(dir, file), "utf8");
    for (const [, name] of source.matchAll(/\brun\("([a-z]+\.[a-z-]+)"/g)) used.add(name);
    for (const [, name] of source.matchAll(/\bwebRun\("([a-z]+\.[a-z-]+)"/g)) used.add(name);
  }
  assert.ok(used.size >= 45, `screens should use the tool set, found ${used.size}`);
  for (const name of used) assert.ok(list.has(name), `screen calls unregistered action ${name}`);
  const route = read("frontend/apps/main/app/api/mobile/admin/route.ts");
  assert.match(route, /if \(action === "web\.run"\) return isWebAction\(body\.name\) && await hasAny\(WEB_ACTIONS\[body\.name\]\.caps\);/);
  assert.match(route, /view\.storage" \|\| action === "view\.ai"\) return await hasAny\("full"\)/);
  assert.match(route, /const userId = access\.userId;/);
  assert.match(route, /runWithStaffToken\(token, async \(\) => \{[\s\S]*?\}, userId\)\)/, "the app user id enters the staff scope");
  const mobileAdmin = read("frontend/apps/main/lib/mobile-admin.ts");
  for (const action of ["web.run", "web.upload", "view.backups", "view.storage", "view.ai"]) assert.ok(mobileAdmin.includes(`"${action}"`), action);
});

test("cookie-reading website actions accept the app's verified user", () => {
  for (const rel of ["frontend/apps/admin/lib/storage-actions.ts", "frontend/apps/admin/lib/ai-chat-actions.ts", "frontend/apps/admin/lib/ai-actions.ts"]) {
    assert.match(read(rel), /const appUser = scopedStaffUserId\(\);\n\s+const session = appUser \? \{ user: \{ id: appUser \} \} : readAdminSessionFromCookies/, rel);
  }
  assert.match(read("frontend/apps/admin/lib/supabase.ts"), /export function scopedStaffUserId\(\): string \| null/);
});

test("website outcomes become plain sentences", async () => {
  const { outcomeFromError, outcomeFromRedirect, outcomeFromResult, redirectTarget } = await import("../apps/main/lib/web-action-outcome.ts");
  const redirect = (url) => Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;replace;${url};307;` });
  assert.equal(redirectTarget(redirect("/admin/radio?radio=saved")), "/admin/radio?radio=saved");
  assert.equal(redirectTarget(new Error("x")), null);

  assert.deepEqual([outcomeFromError(redirect("/admin/radio?radio=saved")).ok, outcomeFromError(redirect("/admin/radio?radio=linked")).ok], [true, false]);
  assert.match(outcomeFromError(redirect("/admin/radio?radio=linked")).message, /still used elsewhere/);
  assert.equal(outcomeFromRedirect("/admin/newsroom/1?published=1").message, "Published. It is live on the website and in the app.");
  assert.equal(outcomeFromRedirect("/admin/newsroom/1?error=published").ok, false);
  assert.equal(outcomeFromRedirect("/site-pages?status=error&reason=photos_invalid").ok, false);
  assert.equal(outcomeFromRedirect("/site-pages?status=saved&rev=4#page-about").ok, true);
  assert.equal(outcomeFromRedirect("/itan-ilu-mi/review?result=stale").ok, false);
  assert.equal(outcomeFromRedirect("/itan-ilu-mi/review?result=missing_public_text").ok, false);
  assert.equal(outcomeFromRedirect("/admin/people?error=portrait-alt-required").ok, false);
  assert.equal(outcomeFromRedirect("/admin/roles?demoted=owner").ok, false);
  assert.equal(outcomeFromRedirect("/admin/roles?demoted=done").ok, true);
  assert.equal(outcomeFromRedirect("/admin/storage?result=no-service").ok, false);
  assert.equal(outcomeFromRedirect("/admin/emails?status=flushed&sent=3&retry=1&skipped=0").message, "3 sent, 1 will be retried.");
  assert.equal(outcomeFromRedirect("/admin/media?media=add").ok, false);
  assert.equal(outcomeFromRedirect("/admin/app-problems?cleared=all").ok, true);

  assert.deepEqual(outcomeFromResult({ status: "error", message: "Give the business a name." }), { ok: false, code: "error", message: "Give the business a name." });
  assert.equal(outcomeFromResult({ status: "success", articleId: "a", outcome: "published" }).message, "Published. It is live on the website and in the app.");
  assert.equal(outcomeFromResult({ status: "success", articleId: "abc", published: false }).detail.articleId, "abc");
  assert.equal(outcomeFromResult(undefined).ok, true);

  assert.equal(outcomeFromError(new Error("Role update was rejected.")).message, "Role update was rejected.");
  assert.equal(outcomeFromError(new Error("fetch failed: ECONNRESET at supabase")).message, "That did not go through. Try again in a moment.");
});

test("forms sent by the app are plain fields only", async () => {
  const { formFromFields, isWebAction } = await import("../apps/main/lib/mobile-web-actions.ts");
  const form = formFromFields({ title: "Hi", featured: ["a", "b"], is_deceased: true, skipped: false, empty: null, n: 3 });
  assert.deepEqual(form.getAll("featured"), ["a", "b"]);
  assert.equal(form.get("is_deceased"), "on");
  assert.equal(form.get("skipped"), null);
  assert.equal(form.get("n"), "3");
  assert.equal(formFromFields({ "bad name": "x" }), null);
  assert.equal(formFromFields({ nested: { a: 1 } }), null);
  assert.equal(formFromFields([1, 2]), null);
  assert.ok(formFromFields(undefined) instanceof FormData);
  assert.equal(isWebAction("news.publish"), true);
  assert.equal(isWebAction("toString"), false);
  assert.equal(isWebAction("constructor"), false);
});

test("the app's newsroom keeps website formatting unless the editor rewrites it", async () => {
  const { bodyToText } = await import("../apps/mobile/src/features/admin/story-body.ts");
  assert.deepEqual(bodyToText({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "One" }] }, { type: "paragraph", content: [{ type: "text", text: "Two" }] }] }), { text: "One\n\nTwo", rich: false });
  assert.equal(bodyToText({ type: "doc", content: [{ type: "heading", content: [{ type: "text", text: "H" }] }] }).rich, true);
  assert.equal(bodyToText({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "b", marks: [{ type: "bold" }] }] }] }).rich, true);
  const story = read("frontend/apps/mobile/app/admin/story.tsx");
  assert.match(story, /const bodyValue = articleId && !textChanged && version \? \(typeof version\.body === "string" \? version\.body : JSON\.stringify\(version\.body\)\) : body;/);
});
