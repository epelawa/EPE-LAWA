// Staff photos can go straight to storage (R2) through a short-lived signed address.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { presignUrl, amzDateOf } from "../apps/admin/lib/r2-presign.ts";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("the signer matches Amazon's published presigned-URL example", () => {
  const url = presignUrl({ method: "GET", host: "examplebucket.s3.amazonaws.com", path: "/test.txt", region: "us-east-1", service: "s3", accessKeyId: "AKIAIOSFODNN7EXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", amzDate: "20130524T000000Z", expiresSeconds: 86400 });
  assert.ok(url.endsWith("X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404"), url);
  assert.equal(amzDateOf(new Date("2026-12-05T10:11:12.345Z")), "20261205T101112Z");
});

test("a staged upload address is one WebP object under incoming/, valid five minutes, content type signed", () => {
  const source = read("frontend/apps/admin/lib/staged-upload.ts");
  assert.match(source, /if \(env\.R2_DIRECT_UPLOADS\?\.trim\(\) !== "1"\) return null;/, "off unless switched on");
  assert.match(source, /const EXPIRES_SECONDS = 300;/);
  assert.match(source, /headers: \{ "content-type": "image\/webp" \}/);
  assert.match(source, /host: `\$\{config\.account\}\.r2\.cloudflarestorage\.com`/);
  // The key pattern the server accepts back from a form.
  const pattern = new RegExp(source.match(/const STAGED_KEY = \/(.+)\/;/)[1]);
  assert.ok(pattern.test("incoming/2026/12/0f8fad5b-d9cb-469f-a165-70867728950e.webp"));
  for (const bad of ["media/covers/a.webp", "incoming/2026/12/../../media/x.webp", "incoming/2026/12/0f8fad5b-d9cb-469f-a165-70867728950e.html", "incoming/2026/12/x.webp"]) assert.equal(pattern.test(bad), false, bad);
});

test("only active staff get an address, and every action falls back to the photo sent with the form", () => {
  const action = read("frontend/apps/admin/lib/staged-upload-action.ts");
  assert.match(action, /^"use server";/);
  assert.match(action, /rpc\("staff_my_capabilities"\)/);
  assert.match(action, /contentType !== "image\/webp"/);
  const helper = read("frontend/apps/admin/lib/staged-upload.ts");
  assert.match(helper, /^import "server-only";/);
  assert.match(helper, /const value = form\.get\(name\);\n  return value instanceof File/, "no staged object: the normal file field");
  assert.match(helper, /void deleteMediaObject\("public", staged\)/, "the staged copy is removed after reading");
  for (const [file, field] of [["lib/actions.ts", "coverUpload"], ["app/(protected)/people/actions.ts", "portrait_file"], ["app/(protected)/broadcasters/actions.ts", "photo_file"], ["app/(protected)/business-review/actions.ts", "logo_file"]]) {
    assert.match(read(`frontend/apps/admin/${file}`), new RegExp(`uploadedFile\\((?:form|formData), "${field}"\\)`), file);
  }
  assert.match(read("frontend/apps/admin/app/(protected)/site-pages/actions.ts"), /await uploadedFile\(form, `photoFile\$\{slot\}`\)/);
  assert.match(read("frontend/apps/admin/lib/actions.ts"), /const upload = hasUploadedFile\(formData, "coverUpload"\);/, "the presence check does not consume the staged copy");
});

test("the pickers wait for the direct upload before Save, and undo it on a new pick", () => {
  for (const file of ["upload-modal-field.tsx", "news-cover-url-fields.tsx"]) {
    const source = read(`frontend/apps/admin/components/${file}`);
    assert.match(source, /holdFormUntil\(input, compressFileInput\(input\)\.then\(async \(sent\) => \{/, file);
    assert.match(source, /await stageDirectUpload\(input, sent\)/, file);
    assert.match(source, /resetStagedUpload\(input\);/, file);
  }
  const client = read("frontend/apps/admin/components/direct-upload.ts");
  assert.match(client, /input\.removeAttribute\("name"\)/, "the big file is no longer sent with the form");
  assert.match(client, /hidden\.name = `\$\{name\}__staged`/);
});

test("the browser may send to R2 (already allowed for live recordings)", async () => {
  const { contentSecurityPolicy } = await import("../apps/main/lib/csp.ts");
  assert.match(contentSecurityPolicy(null), /connect-src [^;]*https:\/\/\*\.r2\.cloudflarestorage\.com/);
  assert.match(contentSecurityPolicy("abc"), /connect-src [^;]*https:\/\/\*\.r2\.cloudflarestorage\.com/);
});
