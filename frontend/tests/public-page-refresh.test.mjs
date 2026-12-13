// Store and listing changes made outside the website (the Android app's RPCs, staff actions in the
// app, the daily store job) refresh the public pages: the database posts a single-use code to
// /api/public/refresh after the change commits (migration 20270203090000_public_page_refresh.sql).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const { publicPathsFor } = await import("../apps/admin/lib/public-refresh.ts");
const { publicAreasFromDatabase, REFRESH_NONCE } = await import("../apps/main/lib/db-refresh.ts");
const { isGateExempt } = await import("../apps/main/lib/maintenance.ts");

test("store changes refresh the homepage Shop local row, the store directory and store pages", () => {
  const paths = publicPathsFor(["stores"]);
  for (const path of ["/", "/stores", "/stores/[slug]"]) assert.ok(paths.includes(path), path);
  // Store pages show listing details (name, logo, area), so listing changes refresh them too.
  const business = publicPathsFor(["business"]);
  for (const path of ["/", "/business-directory", "/business-directory/[slug]", "/stores", "/stores/[slug]"]) assert.ok(business.includes(path), path);
});

test("only the two database areas are accepted, deduplicated; anything else is ignored", () => {
  assert.deepEqual(publicAreasFromDatabase(["stores", "business", "stores"]), ["stores", "business"]);
  assert.deepEqual(publicAreasFromDatabase(["everything", "news", 1, null, "__proto__", "toString"]), []);
  assert.deepEqual(publicAreasFromDatabase(null), []);
  assert.deepEqual(publicAreasFromDatabase("stores"), []);
  assert.ok(REFRESH_NONCE.test("a".repeat(64)));
  for (const bad of ["A".repeat(64), "a".repeat(63), "a".repeat(65), `${"a".repeat(63)}g`]) assert.equal(REFRESH_NONCE.test(bad), false);
});

test("the refresh route spends the code through the service-role function before touching any page", () => {
  const route = read("frontend/apps/main/app/api/public/refresh/route.ts");
  assert.match(route, /export async function POST/);
  assert.doesNotMatch(route, /export async function GET/, "no GET: a crawler or prefetch cannot trigger it");
  const consume = route.indexOf('rpc("public_refresh_consume"');
  const refresh = route.indexOf("refreshPublic(...areas)");
  assert.ok(consume > 0 && refresh > consume, "refresh happens only after the code is spent");
  assert.match(route, /if \(!REFRESH_NONCE\.test\(nonce\)\) return NextResponse\.json\(\{ error: "unauthorized" \}, \{ status: 401/);
  assert.match(route, /if \(!areas\.length\) return NextResponse\.json\(\{ error: "unauthorized" \}, \{ status: 401/);
  assert.match(route, /"cache-control": "no-store"/);
  assert.doesNotMatch(route, /console\.(log|info)\(/);
});

test("the database can reach it during maintenance and without a browser origin", () => {
  assert.equal(isGateExempt("/api/public/refresh"), true);
  assert.equal(isGateExempt("/api/public/refreshx"), false);
  assert.match(read("frontend/apps/main/lib/api-origin.ts"), /"\/api\/public\/refresh",/);
});

test("the migration is additive and bounded", () => {
  const sql = read("backend/supabase/migrations/20270203090000_public_page_refresh.sql");
  assert.doesNotMatch(sql, /\bdrop (table|function|column)\b/i);
  for (const table of ["stores", "products", "businesses", "business_photos"]) {
    assert.match(sql, new RegExp(`after insert or update or delete on public\\.${table}\\s+for each row`), table);
  }
  assert.match(sql, /interval '20 seconds'/, "at most one call per area every 20 seconds");
  assert.match(sql, /grant execute on function public\.public_refresh_consume\(text\) to service_role;/);
  assert.match(sql, /revoke all on function public\.public_refresh_send\(\) from public, anon, authenticated;/);
  // Never waits on a lock (a member's change or the shared minute job must not stall behind it), and
  // a change still in flight keeps its own mark until a later send that happens after it commits.
  assert.match(sql, /if not pg_try_advisory_xact_lock\(hashtext\('public\.public_refresh_send'\)\) then return; end if;/);
  assert.doesNotMatch(sql, /for update|pg_advisory_xact_lock\(|lock table/i);
  assert.match(sql, /insert into public\.public_refresh_marks \(area\) values \(tg_argv\[0\]\);/);
  assert.match(sql, /Rollout order: deploy the website/);
  assert.match(sql, /exception when others then/, "a refresh failure never undoes the member's change");
  // No extra cron job and history rows: it rides on the existing every-minute live sweep job.
  assert.match(sql, /where jobname = 'epe-live-auto-end'/);
  assert.match(sql, /cron\.alter_job\(job_id := v_job,\s+command := rtrim\(btrim\(v_cmd\), ';'\) \|\| '; select public\.public_refresh_tick\(\)'\)/);
  assert.match(sql, /position\('public_refresh_tick' in v_cmd\) = 0/, "running the migration twice does not append twice");
});
