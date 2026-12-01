import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const migration = await readFile(new URL('../../backend/supabase/migrations/20261102200011_business_directory.sql', import.meta.url), 'utf8');
const memberAction = await readFile(new URL('../apps/main/app/business-directory/submit/actions.ts', import.meta.url), 'utf8');
const staffPage = await readFile(new URL('../apps/admin/app/(protected)/business-review/page.tsx', import.meta.url), 'utf8');
const directoryPage = await readFile(new URL('../apps/main/app/business-directory/page.tsx', import.meta.url), 'utf8');
const detailPage = await readFile(new URL('../apps/main/app/business-directory/[slug]/page.tsx', import.meta.url), 'utf8');
const reviewAction = await readFile(new URL('../apps/main/app/business-directory/review-actions.ts', import.meta.url), 'utf8');
// Turn 4 owner brief: business submission works signed in or out. The action resolves the
// member (verified session) or guest contact server-side and always inserts status "submitted".
test('public submissions resolve member or guest server-side and are always forced unpublished', () => {
 assert.match(memberAction, /resolvePublicSubmitter\(f\)/); assert.match(memberAction, /status:"submitted"/);
 assert.match(memberAction, /owner_user_id:submitter\.memberId/); assert.match(memberAction, /verifyHumanCheck\(f, "business_submit"\)/);
 assert.match(memberAction, /return fail\(/);
 assert.match(migration, /if not public\.is_member_active\(\) then[\s\S]*?member_profile_required/); assert.match(migration, /'submitted'\s*\n\s*\);/);
 assert.doesNotMatch(memberAction, /service_role|SUPABASE_SERVICE/);
});
test('public selection does not expose owner id or moderation-private details', () => {
 const publicView = migration.slice(migration.indexOf('create view public.published_businesses'), migration.indexOf('-- RLS', migration.indexOf('create view public.published_businesses')));
 assert.doesNotMatch(publicView, /owner_user_id|verified_by|hidden_reason/);
});
test('staff queue checks business.review and writes only through capability-checked RPCs', () => {
 assert.match(staffPage, /has_capability/); assert.match(staffPage, /business\.review/);
 assert.match(migration, /perform public\.require_capability\('business\.review'\)/);
 assert.match(migration, /business_set_status/); assert.match(migration, /business_verify/);
});
test('member review insert policy requires active non-banned member and published business', () => {
 const policy = migration.slice(migration.indexOf('create policy business_reviews_insert_own'), migration.indexOf('drop policy if exists business_reviews_update_own'));
 assert.match(policy, /is_member_active\(\)/); assert.match(policy, /not public\.is_member_banned\(\)/); assert.match(policy, /b\.status = 'published'/);
});

test('discovery page does not expose inline review forms', () => {
 assert.doesNotMatch(directoryPage, /submitBusinessReview/);
 // Turn 5 redesign brief: search must also cover locations and support a verified filter and sorting, which
 // the fixed-order RPC cannot do. The page now reads the public published_businesses view (still RLS-bound,
 // published-only); site-wide search keeps business_discovery_search (features-batch1).
 assert.match(directoryPage, /from\("published_businesses"\)/);
 assert.match(directoryPage, /searchTerm\(query\.q\)/);
 assert.match(directoryPage, /We couldn’t load the directory/);
});

test('business profile review visibility is gated on moderation with reason and audit trail', async () => {
 const moderationMigration = await readFile(new URL('../../backend/supabase/migrations/20261107220500_marketplace_requests_moderation.sql', import.meta.url), 'utf8');
 assert.match(moderationMigration, /state='pending'/);
 assert.match(moderationMigration, /business_review_moderation_history/);
 assert.match(moderationMigration, /p_reason/);
 assert.doesNotMatch(detailPage, /submitBusinessReview/);
 assert.doesNotMatch(detailPage, /active_business_sponsorships/);
});

test('staff can publish a directory listing directly — guarded, audited, no draft', async () => {
  const staffMigration = await readFile(new URL('../../backend/supabase/migrations/20261121230000_business_staff_create.sql', import.meta.url), 'utf8');
  const staffAction = await readFile(new URL('../apps/admin/app/(protected)/business-review/actions.ts', import.meta.url), 'utf8');
  assert.match(staffMigration, /create or replace function public\.business_staff_create/);
  assert.match(staffMigration, /perform public\.require_capability\('business\.review'\)/);
  assert.match(staffMigration, /'published',\s*\n\s*now\(\)/);
  assert.match(staffMigration, /'staff', 'business\.staff_create', 'business'/);
  assert.match(staffMigration, /revoke all on function public\.business_staff_create\([^)]*\) from public, anon/);
  assert.match(staffMigration, /grant execute on function public\.business_staff_create\([^)]*\) to authenticated/);
  assert.doesNotMatch(staffAction, /\.from\("businesses"\)\.(insert|update|upsert|delete)/);
  assert.match(staffAction, /rpc\("business_staff_create"/);
  assert.match(staffAction, /revalidatePath\("\/business-directory"\)/);
  assert.match(staffPage, /BusinessCreateForm/);
  assert.match(staffPage, /Add a business/);
  assert.doesNotMatch(staffPage, /from\("businesses"\)\.insert/);
});
