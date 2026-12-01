import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const fontStyles = "@epelawa/ui/fonts.css";

test("public and staff apps use the same locally bundled Plus Jakarta Sans variable font", () => {
  const publicLayout = read("frontend/apps/main/app/layout.tsx");
  const staffLayout = read("frontend/apps/admin/app/layout.tsx");
  const publicCss = read("frontend/apps/main/app/globals.css");
  const authCss = read("frontend/apps/main/app/auth/auth.css");
  const staffCss = read("frontend/apps/admin/app/globals.css");
  const fontCss = read("frontend/packages/ui/src/fonts.css");

  // Admin imports the package file; main imports its own copy (see the inlineCss test below).
  assert.ok(staffLayout.includes(`import \"${fontStyles}\"`));
  assert.ok(publicLayout.includes(`import \"./fonts.css\"`));
  for (const layout of [publicLayout, staffLayout]) assert.doesNotMatch(layout, /next\/font\/google/);
  for (const subset of ["latin", "latin-ext", "vietnamese", "cyrillic-ext"]) {
    const filename = `plus-jakarta-sans-${subset}-wght-normal.woff2`;
    assert.ok(fontCss.includes(filename));
    assert.ok(fs.statSync(path.join(root, "frontend/packages/ui/src/fonts", filename)).size > 1000);
  }
  assert.match(fontCss, /font-display: swap/);
  assert.doesNotMatch(fontCss, /https?:|fonts\.googleapis|fonts\.gstatic/);
  assert.match(publicCss, /--font-ui-face:\s*\"Plus Jakarta Sans Variable\"/);
  assert.match(publicCss, /--font-body:\s*var\(--font-ui-face\)/);
  assert.match(staffCss, /font-family:\"Plus Jakarta Sans Variable\",ui-sans-serif/);
  assert.doesNotMatch(publicCss + authCss + staffCss, /fonts\.googleapis\.com|font-family:[^;}]*\b(?:Inter|Georgia|Times New Roman)\b/i);
});

test("both web apps distribute the upstream SIL OFL 1.1 font license", () => {
  const publicLicense = read("frontend/apps/main/public/licenses/plus-jakarta-sans-OFL.txt");
  const staffLicense = read("frontend/apps/admin/public/licenses/plus-jakarta-sans-OFL.txt");

  assert.equal(publicLicense, staffLicense);
  assert.match(publicLicense, /Copyright 2020 The Plus Jakarta Sans Project Authors/);
  assert.match(publicLicense, /SIL OPEN FONT LICENSE Version 1\.1/);
  assert.match(publicLicense, /provided that each copy\s+contains the above copyright notice and this license/);
});

test("main serves its fonts from public/fonts because inlineCss breaks bundled CSS url() paths", () => {
  // With experimental.inlineCss, Next's webpack CSS loader uses publicPath "/", so a bundled
  // url(./fonts/x.woff2) becomes /static/media/x.woff2 (a 404 instead of /_next/static/media).
  const config = read("frontend/apps/main/next.config.ts");
  const publicLayout = read("frontend/apps/main/app/layout.tsx");
  const mainFonts = read("frontend/apps/main/app/fonts.css");
  assert.match(config, /inlineCss: true/);
  assert.doesNotMatch(publicLayout, /@epelawa\/ui\/fonts\.css/);
  const urls = [...mainFonts.matchAll(/url\(([^)]+)\)/g)].map((match) => match[1]);
  assert.equal(urls.length, 4);
  for (const subset of ["latin", "latin-ext", "vietnamese", "cyrillic-ext"]) {
    const url = urls.find((value) => new RegExp(`^/fonts/plus-jakarta-sans-${subset}-wght-normal\\.[0-9a-f]{8}\\.woff2$`).test(value));
    assert.ok(url, `${subset} is served from /fonts/ with a content-hashed name`);
    const local = fs.readFileSync(path.join(root, "frontend/apps/main/public", url));
    const original = fs.readFileSync(path.join(root, "frontend/packages/ui/src/fonts", `plus-jakarta-sans-${subset}-wght-normal.woff2`));
    assert.ok(local.equals(original), `${subset} copy matches the package font`);
  }
  assert.match(mainFonts, /font-display: swap/);
  // Every main stylesheet: no other relative url() that the loader would rewrite to a broken path.
  const cssFiles = [];
  const walk = (dir) => { for (const entry of fs.readdirSync(dir, { withFileTypes: true })) { if (entry.name === "node_modules" || entry.name.startsWith(".")) continue; const full = path.join(dir, entry.name); if (entry.isDirectory()) walk(full); else if (entry.name.endsWith(".css")) cssFiles.push(full); } };
  for (const dir of ["frontend/apps/main/app", "frontend/apps/main/components"]) walk(path.join(root, dir));
  for (const file of cssFiles) assert.doesNotMatch(fs.readFileSync(file, "utf8"), /url\(\s*["']?\.{1,2}\//, `${path.relative(root, file)} has no relative url()`);
  assert.match(config, /source: "\/fonts\/:path\*"[\s\S]*?immutable/);
});
