import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

const mobile = (p) => readFileSync(new URL(`../apps/mobile/${p}`, import.meta.url), "utf8");

test("the app's built-in legal pages match the website source (run `pnpm --filter ./frontend/apps/mobile legal:build`)", async () => {
  const { buildLegalBundle, renderBundle } = await import("../apps/mobile/scripts/build-legal.ts");
  const bundle = buildLegalBundle();
  assert.equal(mobile("src/features/legal/bundled.ts"), renderBundle(bundle), "bundled legal copy is stale: re-run legal:build");
  for (const page of ["terms", "privacy", "guidelines", "about"]) assert.ok(bundle[page].blocks.length >= 10, `${page} has content`);
  assert.equal(bundle.terms.blocks[0].parts[0].text, "1. Agreement");
  const texts = Object.values(bundle).flatMap((page) => page.blocks.flatMap((block) => block.parts.map((part) => part.text)));
  assert.ok(texts.every((text) => !/[{}<>]/.test(text)), "no JSX expressions or tags leak into the app copy");
});

test("legal pages open instantly from the built-in copy and never need a browser", () => {
  const screen = mobile("app/legal/[page].tsx");
  assert.ok(screen.includes("initialData: page ? bundledLegal(page).blocks : undefined"));
  assert.ok(screen.includes("fetchLegalNote(page!)"));
  assert.ok(!screen.includes("openSite(LEGAL_PAGES"), "no 'open in browser' link for the page itself");
});
