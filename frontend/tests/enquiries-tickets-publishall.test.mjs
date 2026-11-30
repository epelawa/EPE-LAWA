import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
const read = (p) => readFile(new URL(`../../${p}`, import.meta.url), "utf8");

test("the newsroom can publish every pending draft in one confirmed pass", async () => {
  const actions = await read("frontend/apps/admin/lib/actions.ts");
  assert.match(actions, /export async function publishAllDrafts/);
  assert.match(actions, /has_capability[\s\S]{0,60}article\.publish/);
  assert.match(actions, /published_version_id !== article\.current_version_id/);
  assert.match(actions, /revalidatePath\("\/news"\)/);
  const page = await read("frontend/apps/admin/app/(protected)/newsroom/page.tsx");
  assert.match(page, /publishAllDrafts/);
  assert.match(page, /ConfirmSubmit/);
  assert.match(page, /Publish all drafts/);
  assert.match(page, /published to the public site/);
  assert.match(page, /publish_denied/);
});

test("enquiries are scrapped: admin queues and navigation no longer count them", async () => {
  const queues = await read("frontend/apps/admin/lib/live-queues.ts");
  assert.doesNotMatch(queues, /staff_enquiry_list|enquiries/);
  const navigation = await read("frontend/apps/admin/lib/navigation.ts");
  assert.doesNotMatch(navigation, /\/enquiries/);
  const hook = await read("frontend/apps/admin/components/use-live-queue-counts.ts");
  assert.doesNotMatch(hook, /enquiries/);
  const chips = await read("frontend/apps/admin/components/queue-live-counts.tsx");
  assert.doesNotMatch(chips, /enquiries/i);
  assert.equal(existsSync(new URL("../../frontend/apps/admin/app/(protected)/enquiries/page.tsx", import.meta.url)), false, "the enquiries route is gone");
});

test("the enquiry action opens support tickets and the migration moves open enquiries once", async () => {
  const action = await read("frontend/apps/main/app/enquiry/actions.ts");
  assert.match(action, /from\("support_tickets"\)\.insert/);
  assert.match(action, /sendTicketEmail\(ticket, "created"/);
  assert.doesNotMatch(action, /private_enquiry_submit/);
  const migration = await read("backend/supabase/migrations/20261204200000_enquiries_into_support_tickets.sql");
  assert.match(migration, /insert into public\.support_tickets/);
  assert.match(migration, /status = 'resolved'/);
  assert.match(migration, /audit_event\('system', 'enquiry\.migrated'/);
});
