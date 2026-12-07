// Turn 101: system alerts reach only Owner/Super admin/Developer in plain words;
// listing edits auto-approve; live listings are promoted; ads update in real time.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const migration = read("backend/supabase/migrations/20270116090000_notifications_listings_ads_live.sql");

test("system alerts go only to the owner, Super admins and Developers, as admin alerts in plain words", () => {
  assert.match(migration, /r\.name in \('Owner', 'Super admin', 'Developer'\)/);
  assert.doesNotMatch(migration.slice(migration.indexOf("function public.ops_alert_recipients"), migration.indexOf("function public.plain_alert_text")), /admin\.access/);
  assert.match(migration, /then 'admin_urgent' else 'admin_alert' end/);
  assert.doesNotMatch(migration.slice(migration.indexOf("function public.ops_notify_admins"), migration.indexOf("revoke all on function public.ops_notify_admins")), /'admin_message'/);
  assert.match(migration, /plain_alert_text/);
  assert.match(migration, /delete from public\.notifications n\s+where n\.kind = 'admin_message' and n\.url like '\/admin\/%'/);
});

test("ticket replies have their own switch and the bell updates live", () => {
  assert.match(migration, /in_app_support boolean/);
  assert.match(migration, /when p_kind = 'support_reply' then 'support'/);
  assert.match(migration, /create trigger notifications_nudge after insert or update of read_at on public\.notifications/);
});

test("owners edit listings and edits to a live listing are approved automatically", () => {
  assert.match(migration, /create or replace function public\.member_business_update/);
  assert.match(migration, /v_next := case when v_status = 'rejected' then 'submitted' else v_status end/);
  const lib = read("frontend/apps/main/lib/business-resubmit.ts");
  assert.match(lib, /rpc\("member_business_update"/);
  assert.match(lib, /Your changes are live now/);
  const screen = read("frontend/apps/mobile/app/my-businesses.tsx");
  assert.match(screen, /label="Edit listing"/);
});

test("a live listing joins the ad carousel and Featured until it ends", () => {
  assert.match(migration, /create trigger listing_order_promote after insert or update of status, ends_at on public\.listing_orders/);
  assert.match(migration, /insert into public\.business_ad_slots \(business_id, position, is_active, source, auto_until\)/);
  assert.match(migration, /insert into public\.business_featured \(business_id, starts_at, ends_at\)/);
  assert.match(migration, /s\.auto_until is null or s\.auto_until > now\(\)/);
});

test("ads added or paused show at once on the website and the app", () => {
  assert.match(migration, /realtime\.send\(jsonb_build_object\('table', tg_table_name\), 'changed', 'public-ads', false\)/);
  assert.match(read("frontend/apps/main/components/sponsor-live.tsx"), /\.channel\("public-ads"\)/);
  assert.match(read("frontend/apps/main/components/sponsor-slot.tsx"), /<SponsorLive /);
  assert.match(read("frontend/apps/mobile/src/features/discover/ads-live.ts"), /const ADS_TOPIC = "public-ads"/);
  assert.match(read("frontend/apps/mobile/src/components/content/sponsored-carousel.tsx"), /useAdsLive\(\);/);
});

test("admin web has a Listings & plans page with promo codes", () => {
  const page = read("frontend/apps/admin/app/(protected)/listings/page.tsx");
  const actions = read("frontend/apps/admin/app/(protected)/listings/actions.ts");
  assert.match(page, /Create a promo code/);
  assert.match(actions, /rpc\("staff_listing_catalog_save"/);
  assert.match(read("frontend/apps/admin/lib/navigation.ts"), /"\/listings": \["order\.manage"\]/);
  assert.match(read("frontend/apps/main/app/admin/(protected)/listings/page.tsx"), /admin\/app\/\(protected\)\/listings\/page/);
});
