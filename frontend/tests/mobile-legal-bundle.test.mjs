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
  assert.ok(screen.includes("fetchLegalEdit(page!)"), "an Admin edit replaces the page");
  assert.ok(!screen.includes("A note from EPE LAWA"), "edits are never shown as a separate note");
  assert.ok(!screen.includes("openSite(LEGAL_PAGES"), "no 'open in browser' link for the page itself");
});

test("Admin edits become the page itself: editors open with the full written page (T136)", async () => {
  const { buildPageTexts, renderPageTexts } = await import("../apps/mobile/scripts/build-legal.ts");
  const rendered = renderPageTexts(buildPageTexts());
  assert.equal(mobile("src/features/legal/page-text-defaults.ts"), rendered, "editable page text is stale: re-run legal:build");
  assert.equal(readFileSync(new URL("../apps/admin/lib/legal-page-text.ts", import.meta.url), "utf8"), rendered, "Admin copy is stale: re-run legal:build");
  const { pageTextToBlocks, blocksToPageText, isFullPageText } = await import("../apps/mobile/src/features/legal/page-text.ts");
  const texts = buildPageTexts();
  for (const page of ["terms", "privacy", "guidelines"]) {
    assert.ok(isFullPageText(texts[page]), `${page} text is a full page`);
    const parsed = pageTextToBlocks(texts[page]);
    assert.equal(parsed.updated, "10 December 2026", `${page} date`);
    // Round trip: text → blocks → text is stable, so saving without changes changes nothing.
    assert.equal(blocksToPageText(parsed.blocks, parsed.updated), texts[page], `${page} round trip`);
  }
  assert.equal(isFullPageText("A short note."), false, "a short note never replaces a legal page");
  const site = (p) => readFileSync(new URL(`../apps/main/${p}`, import.meta.url), "utf8");
  for (const page of ["terms", "privacy", "guidelines"]) {
    const source = site(`app/${page}/page.tsx`);
    assert.match(source, /<EditableLegal page="/, `${page} uses the merged editor`);
    assert.doesNotMatch(source, /SitePageNote|A note from EPE LAWA/, `${page} has no separate note`);
  }
});

test("privacy policy covers what Google Play reviewers check (T136)", () => {
  const privacy = readFileSync(new URL("../apps/main/app/privacy/page.tsx", import.meta.url), "utf8");
  assert.match(privacy, /title="Privacy policy"/);
  for (const needle of [
    /com\.epelawa\.mobile/, /when the app is closed or not in use/, /Limited Use requirements/, /api-services-user-data-policy/,
    /Contacts/, /Crash logs and diagnostics/, /No advertising ID/, /encrypted in transit/, /What is deleted/, /What is kept/,
    /href="\/delete-account"/, /\{CONTACT_EMAIL\}/, /Data controller/, /not directed at children under 13/, /do not sell personal data/i,
  ]) assert.match(privacy, needle, String(needle));
});

test("sensitive permissions show a prominent disclosure before the system request (T136)", () => {
  const journey = mobile("src/features/journey/store.ts");
  assert.match(journey, /when the app is closed or not in use/);
  assert.match(journey, /await backgroundDisclosure\(\)\)\) await Location\.requestBackgroundPermissionsAsync/);
  const chatNew = mobile("app/chat-new.tsx");
  assert.match(chatNew, /contactsPermissionGranted\(\)[\s\S]{0,200}CONTACTS_DISCLOSURE[\s\S]{0,400}matchContacts\(\)/);
  assert.match(mobile("src/features/chat/contacts.ts"), /only those codes are sent to EPE LAWA/);
});
