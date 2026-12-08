// App photo uploads, optional cover details and drafts that survive leaving the app.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => readFileSync(path.join(root, rel), "utf8");

test("app photos upload natively and fall back to the server relay", () => {
  const web = read("frontend/apps/mobile/src/features/admin/web.ts");
  assert.match(web, /FileSystem\.uploadAsync\(url, uri/);
  assert.match(web, /FileSystemUploadType\.BINARY_CONTENT/);
  assert.match(web, /"web\.upload-relay"/);
  assert.doesNotMatch(web, /\.blob\(\)/, "the Blob PUT that storage refused is gone");
  const actions = read("frontend/apps/main/lib/mobile-admin.ts");
  assert.match(actions, /"web\.upload-relay"/);
  const route = read("frontend/apps/main/app/api/mobile/admin/route.ts");
  assert.match(route, /case "web\.upload-relay"/);
  assert.match(route, /relayStagedUpload/);
  const staged = read("frontend/apps/admin/lib/staged-upload-action.ts");
  assert.match(staged, /export async function relayStagedUpload/);
  assert.match(staged, /staff_my_capabilities/, "relay is for active staff only");
  assert.match(staged, /RIFF[\s\S]*WEBP/, "relay only stores WebP");
});

test("uploaded covers are registered with an allowed media kind", () => {
  const actions = read("frontend/apps/admin/lib/actions.ts");
  assert.doesNotMatch(actions, /p_kind: "cover"/);
  assert.match(actions, /p_kind: "image"/);
});

test("cover alt text, credit, source, licence and caption are optional everywhere", () => {
  const migration = read("backend/supabase/migrations/20270125090000_optional_cover_details.sql");
  assert.match(migration, /p_cover_alt is null or/);
  assert.match(migration, /p_cover_credit is null or/);
  assert.match(migration, /p_cover_source_url is null or public\.news_cover_url_is_safe/);
  assert.match(migration, /p_cover_license_url is null or public\.news_cover_url_is_safe/);
  const actions = read("frontend/apps/admin/lib/actions.ts");
  assert.doesNotMatch(actions, /rawAlt\.length < 1/);
  assert.doesNotMatch(actions, /rawCredit\.length < 1/);
  const story = read("frontend/apps/mobile/app/admin/story.tsx");
  assert.doesNotMatch(story, /!coverAlt\.trim\(\) \|\|/);
  assert.match(story, /Source page \(optional, https\)/);
  const cover = read("frontend/apps/main/lib/published-news-cover.ts");
  assert.match(cover, /row\.title\?\.trim\(\)/, "a cover without alt text still shows, described by the headline");
});

test("admin forms and chat keep unsaved text when the app is left", () => {
  const drafts = read("frontend/apps/mobile/src/lib/form-drafts.ts");
  assert.match(drafts, /readSealed|writeSealed/, "drafts live in the encrypted vault");
  assert.match(drafts, /AppState\.addEventListener\("change"/, "written at once when the app goes to the background");
  for (const screen of ["story", "careers", "person", "business", "media", "tourism", "itan", "listings", "radio", "reports", "pages", "history"]) {
    assert.match(read(`frontend/apps/mobile/app/admin/${screen}.tsx`), /useFormDraft\(/, `${screen} keeps a draft`);
  }
  const chat = read("frontend/apps/mobile/src/features/chat/drafts.ts");
  assert.match(chat, /AppState\.addEventListener\("change"/);
  assert.match(read("frontend/apps/mobile/src/features/chat/engine.ts"), /clearFormDrafts\(\)/, "sign-out removes form drafts");
});
