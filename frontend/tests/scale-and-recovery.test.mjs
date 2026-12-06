// Phase F: database time limits, the weekly restore test, usage alerts,
// homepage photos on R2 and the load-test script.
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { timedFetch, timedGlobal, DB_FETCH_TIMEOUT_MS, DB_JOB_FETCH_TIMEOUT_MS } from "../apps/main/lib/timed-fetch.ts";
import { siteImageBase, siteImageUrl, siteImageOrigin, SITE_IMAGE_PREFIX } from "../apps/main/lib/site-images.ts";
import { readOpsOverview, metricValueText, restoreTestSummary } from "../apps/main/lib/ops-overview.ts";
import { resolveDeepLink } from "../apps/mobile/src/lib/deep-links.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (path) => readFileSync(root + path, "utf8");

function walk(dir, out = []) {
  for (const name of readdirSync(root + dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const path = `${dir}/${name}`;
    if (statSync(root + path).isDirectory()) walk(path, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(path);
  }
  return out;
}

test("timed fetch cancels a stalled call and keeps the caller's own signal", async () => {
  const original = globalThis.fetch;
  // AbortSignal.timeout's timer does not hold the process open (a real server's
  // sockets do), so keep the event loop alive while the fake call is pending.
  const keepAlive = setInterval(() => {}, 1000);
  try {
    globalThis.fetch = (_input, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(init.signal.reason));
    });
    const started = Date.now();
    // AbortError (not TimeoutError) so the Supabase client does not retry past the limit.
    await assert.rejects(timedFetch(50)("https://example.invalid"), (error) => error.name === "AbortError" && /longer than 50 ms/.test(error.message));
    assert.ok(Date.now() - started < 2000);
    const caller = new AbortController();
    const pending = timedFetch(10_000)("https://example.invalid", { signal: caller.signal });
    caller.abort(new Error("caller stopped"));
    await assert.rejects(pending, /caller stopped/);
  } finally {
    globalThis.fetch = original;
    clearInterval(keepAlive);
  }
  assert.ok(DB_FETCH_TIMEOUT_MS > 8000, "longer than the database's own 8 s so its error comes back first");
  assert.ok(DB_JOB_FETCH_TIMEOUT_MS > DB_FETCH_TIMEOUT_MS);
  assert.deepEqual(Object.keys(timedGlobal({ Authorization: "Bearer x" })).sort(), ["fetch", "headers"]);
  assert.deepEqual(Object.keys(timedGlobal()), ["fetch"]);
});

test("every server-side Supabase client in the website and admin has the time limit", () => {
  const files = [...walk("frontend/apps/main"), ...walk("frontend/apps/admin")]
    .filter((path) => !path.endsWith("supabase.client.ts"))
    .filter((path) => {
      const source = read(path);
      return /from "@supabase\/(supabase-js|ssr)"/.test(source) && /\b(createClient|createServerClient|createStatelessClient|createAnonClient|createSupabaseClient)\(\s*(url|endpoint|process)/.test(source);
    });
  assert.ok(files.length >= 15, `found ${files.length} client factories`);
  for (const path of files) assert.match(read(path), /timedGlobal\(/, `${path} creates a Supabase client without timedGlobal`);
  // Background jobs get the longer limit.
  for (const path of ["frontend/apps/main/lib/cron-database.ts", "frontend/apps/main/lib/digest-mailer.ts"]) {
    assert.match(read(path), /timedGlobal\(undefined, DB_JOB_FETCH_TIMEOUT_MS\)/, path);
  }
});

const migration = read("backend/supabase/migrations/20270103090000_ops_usage_alerts_and_restore_drills.sql");
const notifyFix = read("backend/supabase/migrations/20270103091000_ops_notify_admins_member_profiles.sql");

test("usage alerts and restore records stay server-side", () => {
  for (const table of ["ops_usage_limits", "ops_usage_alerts", "ops_restore_drills"]) {
    assert.match(migration, new RegExp(`alter table public\\.${table} enable row level security`), table);
    assert.match(migration, new RegExp(`revoke all on public\\.${table} from public, anon, authenticated`), table);
  }
  for (const fn of ["ops_alert_recipients()", "ops_usage_metrics()", "ops_usage_check()"]) {
    assert.ok(migration.includes(`revoke all on function public.${fn} from public, anon, authenticated;`), fn);
  }
  assert.match(migration, /revoke all on function public\.ops_record_restore_drill\([^)]*\) from public, anon, authenticated, service_role;/);
  // Only the overview is callable by staff, and it checks the capability itself.
  assert.match(migration, /grant execute on function public\.staff_ops_overview\(\) to authenticated;/);
  assert.match(migration, /has_capability\('backup\.read'\)/);
  // Alerts are once a day per level, and links stay inside the admin area.
  assert.match(migration, /interval '24 hours'/);
  assert.match(migration, /'\/admin\/backups'/);
  // Scheduled jobs get a time limit in front of their command, and the check is scheduled.
  assert.match(migration, /cron\.alter_job\(j\.jobid, command := format\('set statement_timeout = %L; %s'/);
  assert.match(migration, /cron\.schedule\('epe-ops-usage-check', '7 \* \* \* \*'/);
  assert.match(migration, /if not exists \(select 1 from pg_extension where extname = 'pg_cron'\)/);
  assert.doesNotMatch(migration.replace(/create or replace function public\.ops_cron_failures_day[\s\S]*?\$\$;/, ""), /from cron\.job_run_details/);
  // Notifications need a member profile; one failed insert never stops the caller.
  assert.match(notifyFix, /exists \(select 1 from public\.profiles p where p\.user_id = r\.user_id\)/);
  assert.match(notifyFix, /exception when others then/);
});

const drill = read(".github/workflows/db-restore-drill.yml");
const restore = read(".github/workflows/db-restore.yml");
const backup = read(".github/workflows/db-backup.yml");

test("the restore test replays backups exactly like the real restore, never into live", () => {
  const flags = (text) => (text.match(/pg_restore --clean[^\n]*\n[^\n]*--single-transaction --exit-on-error/) ?? [""])[0].replace(/\\\s*\n\s*/g, " ").replace(/\s+/g, " ").match(/--[a-z-]+/g);
  assert.deepEqual(flags(drill), flags(restore));
  assert.match(drill, /--dbname "\$DRILL_DSN"/);
  assert.doesNotMatch(drill, /pg_restore[^\n]*DATABASE_URL/);
  assert.doesNotMatch(drill, /environment: production-restore/);
  assert.match(drill, /DRILL_IMAGE: supabase\/postgres:17\.\d+\.\d+\.\d+/);
  assert.match(drill, /cron: "30 2 \* \* 0"/);
  // The result is passed as psql variables, never pasted into SQL.
  assert.match(drill, /select public\.ops_record_restore_drill\(:'key', :'ok'::boolean/);
  assert.match(drill, /sha256sum -c/);
  for (const workflow of [drill, restore, backup]) assert.match(workflow, /postgresql-client-(17|\$\{PG_MAJOR\})/);
  assert.match(drill, /PG_MAJOR: "17"/);
});

test("the restore test's counter reads the archive and spots missing or short tables", { skip: spawnSync("python3", ["--version"]).status !== 0 }, () => {
  const script = root + "scripts/ops/restore_drill.py";
  const sample = [
    "COPY public.articles (id, title) FROM stdin;", "1\tOne", "2\tTwo", "\\.", "",
    'COPY public."Odd ""Name""" (id) FROM stdin;', "\\.", "",
    "COPY auth.users (id) FROM stdin;", "u1", "\\.",
  ].join("\n");
  const expected = spawnSync("python3", [script, "expected"], { input: sample, encoding: "utf8" });
  assert.equal(expected.status, 0, expected.stderr);
  assert.deepEqual(JSON.parse(expected.stdout), { "auth.users": 1, "public.articles": 2, 'public."Odd ""Name"""': 0 });
  const truncated = spawnSync("python3", [script, "expected"], { input: "COPY public.a (id) FROM stdin;\n1\n", encoding: "utf8" });
  assert.notEqual(truncated.status, 0, "an archive cut off mid-table is an error");
});

test("the Backups desk can start the restore test, on the website and in the app", () => {
  assert.match(read("frontend/apps/admin/lib/backup-dispatch.ts"), /"db-restore-drill\.yml"/);
  const actions = read("frontend/apps/admin/app/(protected)/backups/actions.ts");
  assert.match(actions, /export async function requestRestoreTest[\s\S]*requireCapability\("backup\.create"\)[\s\S]*dispatchBackupWorkflow\("db-restore-drill\.yml"/);
  assert.match(read("frontend/apps/main/lib/mobile-web-actions.ts"), /"backups\.restore_test": \{[^}]*requestRestoreTest, caps: \["backup\.create"\]/);
  assert.match(read("frontend/apps/admin/app/(protected)/backups/page.tsx"), /db\.rpc\("staff_ops_overview"\)/);
  const app = read("frontend/apps/mobile/app/admin/backups.tsx");
  assert.match(app, /run\("backups\.restore_test"/);
  assert.match(read("frontend/apps/mobile/src/features/admin/ops.ts"), /staffRpc\("staff_ops_overview"\)/);
  assert.equal(resolveDeepLink("/admin/backups"), "/admin/backups");
  assert.equal(resolveDeepLink("/admin/users"), null);
});

test("the overview is read defensively", () => {
  const overview = readOpsOverview({
    checked_at: "2027-01-03T10:00:00Z",
    metrics: [{ metric: "database_mb", label: "Database size", unit: "MB", value: "33.2", warn: "350", critical: 450, level: "ok", advice: "x" }, { label: "no key" }],
    alerts: [{ id: 1, metric: "push_backlog", level: "weird", message: "Stuck", created_at: "2027-01-03T09:00:00Z" }],
    drills: [{ id: 2, backup_key: "db-backups/a/b.dump", ok: true, tables: 120, restored_rows: "45000", mismatches: "nope", run_url: "javascript:alert(1)", created_at: "2027-01-02T02:40:00Z" }],
  });
  assert.equal(overview.metrics.length, 1);
  assert.equal(overview.metrics[0].value, 33.2);
  assert.equal(metricValueText(overview.metrics[0]), "33.2 MB");
  assert.equal(metricValueText({ value: 16.7, unit: "%" }), "16.7%");
  assert.equal(overview.alerts[0].level, "warning");
  assert.equal(overview.drills[0].run_url, null);
  assert.deepEqual(overview.drills[0].mismatches, []);
  assert.equal(restoreTestSummary(overview.drills).tone, "success");
  assert.equal(restoreTestSummary([]).tone, "warning");
  assert.equal(restoreTestSummary([{ ...overview.drills[0], ok: false, detail: "2 tables differ" }]).tone, "danger");
  assert.deepEqual(readOpsOverview(null), { checkedAt: null, metrics: [], alerts: [], drills: [], selfHeal: null });
});

test("homepage photos switch to R2 only when turned on, and only for the photo folders", () => {
  assert.equal(siteImageBase("", "https://media.example.com"), null);
  assert.equal(siteImageBase("0", "https://media.example.com"), null);
  assert.equal(siteImageBase("1", "http://media.example.com"), null);
  assert.equal(siteImageBase("1", "https://user:pw@media.example.com"), null);
  assert.equal(siteImageBase("1", "not a url"), null);
  const base = siteImageBase("1", "https://media.example.com/");
  assert.equal(base, `https://media.example.com/${SITE_IMAGE_PREFIX}`);
  assert.equal(siteImageUrl("/hero/optimized/avif/02-epe-epe-town-jpg-1280.avif", base), "https://media.example.com/site/hero/optimized/avif/02-epe-epe-town-jpg-1280.avif");
  assert.equal(siteImageUrl("/home-hero/optimized/jpg/new-epe-road-1280.jpg", base), "https://media.example.com/site/home-hero/optimized/jpg/new-epe-road-1280.jpg");
  assert.equal(siteImageUrl("/brand-logo.png", base), "/brand-logo.png");
  assert.equal(siteImageUrl("/hero/../share.png", base), "/hero/../share.png");
  assert.equal(siteImageUrl("/hero/optimized/avif/x.avif", null), "/hero/optimized/avif/x.avif");
  assert.equal(siteImageOrigin(base), "https://media.example.com");
  assert.equal(siteImageOrigin(null), null);

  const carousel = read("frontend/apps/main/components/hero-carousel.tsx");
  assert.match(carousel, /siteImageUrl\(variant\.src\)/);
  assert.match(carousel, /fallbackSrc: siteImageUrl\(slide\.fallbackSrc\)/);
  assert.match(carousel, /preconnect\(IMAGE_ORIGIN\)/);

  // The workflow uploads to the same prefix and checks every path the manifest uses.
  const workflow = read(".github/workflows/site-images-to-r2.yml");
  assert.match(workflow, new RegExp(`PREFIX: ${SITE_IMAGE_PREFIX}\\b`));
  assert.match(workflow, /for folder in hero home-hero/);
  assert.match(workflow, /hero-images\.json/);
  assert.match(workflow, /secrets\.R2_BUCKET_PUBLIC/);
  const manifest = JSON.parse(read("frontend/apps/main/lib/hero-images.json"));
  for (const slide of manifest) {
    for (const variant of [...Object.values(slide.avif), ...Object.values(slide.webp)]) {
      assert.notEqual(siteImageUrl(variant.src, base), variant.src, `${variant.src} would stay on the website`);
    }
  }
});

test("the load test only reads, and refuses the live site unless asked", () => {
  const script = read("scripts/load/k6-public.js");
  assert.doesNotMatch(script, /http\.(post|put|patch|del)\(/);
  assert.match(script, /I_MEAN_PRODUCTION/);
  assert.match(script, /http_req_failed: \["rate<0\.01"\]/);
  for (const profile of ["smoke", "average", "peak", "spike"]) assert.match(script, new RegExp(`${profile}: \\[`));
  const doc = read("docs/scale-and-recovery.md");
  for (const heading of ["Time limits", "Restore test", "Usage alerts", "Homepage photos on R2", "Load-test plan"]) assert.match(doc, new RegExp(heading), heading);
  assert.ok(existsSync(root + "scripts/ops/restore_drill.py"));
});

test("backup requests are audited through a function staff can actually call", () => {
  const sql = read("backend/supabase/migrations/20270103092000_staff_audit_backup.sql");
  assert.match(sql, /security definer\s+set search_path = ''/);
  assert.match(sql, /when 'backup\.restore'\s+then 'backup\.restore'/);
  assert.match(sql, /p_outcome not in \('success', 'denied', 'error'\)/);
  assert.match(sql, /revoke all on function public\.staff_audit_backup\(text, text, uuid, text\) from public, anon;/);
  const actions = read("frontend/apps/admin/app/(protected)/backups/actions.ts");
  assert.match(actions, /db\.rpc\("staff_audit_backup"/);
  assert.doesNotMatch(actions, /audit\(db,[^)]*"(requested|rejected)"\)|p_actor_kind/);
  // audit_event's arguments have no p_ prefix.
  const submit = read("frontend/apps/main/app/business-directory/submit/actions.ts");
  assert.match(submit, /rpc\("audit_event",\{actor_kind:"system",action:"business\.public_submit"/);
  for (const path of [...walk("frontend/apps/main"), ...walk("frontend/apps/admin")]) {
    assert.doesNotMatch(read(path), /rpc\("audit_event",\s*\{\s*p_/, path);
  }
});
