// Phase F: database time limits, the weekly restore test, usage alerts,
// homepage photos on R2 and the load-test script.
import { readFileSync, readdirSync, statSync, existsSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

const restoreScript = read("scripts/ops/restore_db.sh");
const bootstrapScript = read("scripts/ops/restore_test_bootstrap.sh");

test("the restore test replays backups exactly like the real restore, never into live", () => {
  // One restore path: both workflows run scripts/ops/restore_db.sh.
  assert.match(restore, /scripts\/ops\/restore_db\.sh "restore\/\$\{FILE\}" "\$DATABASE_URL"\n/);
  assert.match(drill, /scripts\/ops\/restore_db\.sh "drill\/\$\{FILE\}" "\$DRILL_DSN" --test;/);
  assert.doesNotMatch(restore, /pg_restore --clean/, "the live restore goes through the script");
  assert.doesNotMatch(drill, /pg_restore --clean/, "the test goes through the script");
  // The script: one transaction, stop at the first error, the app replayed with --clean,
  // extensions never dropped, and no row data in the public log.
  assert.match(restoreScript, /--single-transaction -f -/);
  assert.match(restoreScript, /-v ON_ERROR_STOP=1/);
  assert.match(restoreScript, /pg_restore --clean --if-exists --no-owner --no-privileges --use-list="\$WORK\/restore\.list"/);
  assert.match(restoreScript, /pg_restore --no-owner --no-privileges --use-list="\$WORK\/extensions\.list"/);
  assert.match(restoreScript, /grep -E '\(ERROR\|FATAL\|error\):'/);
  assert.doesNotMatch(restoreScript, /cat "\$WORK\/psql\.err"/);
  // The test's superuser step only ever touches a local throwaway database; postgres restores.
  assert.match(bootstrapScript, /Refusing: the bootstrap only runs against a local throwaway database/);
  assert.match(drill, /restore_test_bootstrap\.sh "drill\/\$\{FILE\}" "\$DRILL_ADMIN_DSN"/);
  assert.match(drill, /echo "DRILL_ROLE=postgres"/);
  assert.doesNotMatch(drill, /(restore_db|restore_test_bootstrap)\.sh[^\n]*DATABASE_URL/);
  assert.doesNotMatch(drill, /pg_restore[^\n]*DATABASE_URL/);
  // Only runs from main write their result to live.
  assert.match(drill, /if: always\(\) && github\.ref == 'refs\/heads\/main'/);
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

test("the restore keeps to the app's objects and leaves Supabase's own alone", { skip: spawnSync("python3", ["--version"]).status !== 0 }, () => {
  const script = root + "scripts/ops/restore_plan.py";
  // A table of contents as pg_restore --list prints it for this project (trimmed).
  const toc = [
    "; Archive created at 2026-12-13 13:59:14 UTC",
    "14; 2615 18709 SCHEMA - archive postgres",
    "10; 2615 17640 SCHEMA - auth supabase_admin",
    "9; 2615 17602 SCHEMA - extensions postgres",
    "4; 3079 18006 EXTENSION - btree_gist ",
    "3115; 0 0 COMMENT - EXTENSION btree_gist ",
    "534; 1255 18671 FUNCTION public auth_user_autoprofile() postgres",
    "290; 1255 17678 FUNCTION auth uid() supabase_auth_admin",
    "246; 1259 18710 TABLE archive forum_posts postgres",
    "227; 1259 17641 TABLE auth users supabase_auth_admin",
    "240; 1259 18656 TABLE public profiles postgres",
    "3107; 0 18710 TABLE DATA archive forum_posts postgres",
    "3090; 0 17649 TABLE DATA auth identities supabase_auth_admin",
    "3093; 0 17671 TABLE DATA auth schema_migrations supabase_auth_admin",
    "3089; 0 17641 TABLE DATA auth users supabase_auth_admin",
    "3200; 0 17690 TABLE DATA storage vector_indexes supabase_storage_admin",
    "3101; 0 17728 TABLE DATA cron job supabase_admin",
    "3102; 0 18656 TABLE DATA public profiles postgres",
    "3098; 0 17712 TABLE DATA realtime messages supabase_realtime_admin",
    "3122; 0 0 SEQUENCE SET auth refresh_tokens_id_seq supabase_auth_admin",
    "2930; 2620 18672 TRIGGER auth users auth_user_autoprofile supabase_auth_admin",
    "2931; 2620 17709 TRIGGER storage objects update_objects_updated_at supabase_storage_admin",
    "3082; 3256 18695 POLICY storage objects chat_media_member_read supabase_storage_admin",
    "3091; 3256 18699 POLICY cron job cron_job_policy supabase_admin",
    "3085; 6104 17748 PUBLICATION - supabase_realtime postgres",
    "3086; 6104 17749 PUBLICATION - supabase_realtime_messages_publication supabase_admin",
    "3088; 6106 18725 PUBLICATION TABLE public supabase_realtime profiles postgres",
    "2876; 3466 17747 EVENT TRIGGER - pgrst_drop_watch supabase_admin",
    "2877; 3466 17750 EVENT TRIGGER - ensure_rls postgres",
  ].join("\n");
  const schemaSql = [
    "-- Name: users auth_user_autoprofile; Type: TRIGGER; Schema: auth; Owner: -",
    "CREATE TRIGGER auth_user_autoprofile AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.auth_user_autoprofile();",
    "-- Name: objects update_objects_updated_at; Type: TRIGGER; Schema: storage; Owner: -",
    "CREATE TRIGGER update_objects_updated_at BEFORE UPDATE ON storage.objects FOR EACH ROW EXECUTE FUNCTION storage.update_updated_at_column();",
  ].join("\n");
  const target = ["table\tauth.users", "table\tauth.identities", "sequence\tauth.refresh_tokens_id_seq", "fk\tauth.identities>auth.users"].join("\n");
  const dir = mkdtempSync(join(tmpdir(), "restore-plan-"));
  try {
    writeFileSync(join(dir, "toc.txt"), toc);
    writeFileSync(join(dir, "schema.sql"), schemaSql);
    writeFileSync(join(dir, "target.tsv"), target);
    const run = spawnSync("python3", [script, "plan", "--toc", join(dir, "toc.txt"), "--schema-sql", join(dir, "schema.sql"), "--target", join(dir, "target.tsv"), "--out", dir], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    const list = readFileSync(join(dir, "restore.list"), "utf8");
    const plan = JSON.parse(readFileSync(join(dir, "plan.json"), "utf8"));
    const has = (text) => list.split("\n").some((line) => line.includes(text));
    // The object that failed on 6 and 13 Dec, and everything else Supabase owns, stays out.
    for (const text of ["pgrst_drop_watch", "SCHEMA - auth", "SCHEMA - extensions", "FUNCTION auth uid()", "TABLE auth users supabase", "update_objects_updated_at", "cron_job_policy", "TABLE DATA auth schema_migrations", "TABLE DATA storage vector_indexes", "TABLE DATA cron job", "TABLE DATA realtime messages", "supabase_realtime_messages_publication", "EXTENSION"]) {
      assert.ok(!has(text), `${text} must not be replayed`);
    }
    // The app: its schemas in full, its trigger and policy on Supabase tables, its event trigger, account rows.
    for (const text of ["SCHEMA - archive", "FUNCTION public auth_user_autoprofile()", "TABLE public profiles", "TABLE DATA archive forum_posts", "TABLE DATA auth users", "TABLE DATA auth identities", "SEQUENCE SET auth refresh_tokens_id_seq", "TRIGGER auth users auth_user_autoprofile", "POLICY storage objects chat_media_member_read", "PUBLICATION TABLE public supabase_realtime profiles", "EVENT TRIGGER - ensure_rls"]) {
      assert.ok(has(text), `${text} must be replayed`);
    }
    // Supabase keeps its foreign keys while rows load: users before identities.
    assert.ok(list.indexOf("TABLE DATA auth users") < list.indexOf("TABLE DATA auth identities"));
    assert.deepEqual(plan.app_schemas, ["archive", "public"]);
    assert.deepEqual(plan.emptied_platform_tables, ["auth.identities", "auth.users"]);
    assert.equal(plan.cron_jobs, true);
    assert.match(readFileSync(join(dir, "extensions.list"), "utf8"), /EXTENSION - btree_gist/);
    const prelude = readFileSync(join(dir, "prelude.sql"), "utf8");
    assert.match(prelude, /truncate table auth\.identities, auth\.users cascade;/);
    assert.match(prelude, /create publication %I', 'supabase_realtime'/);
    // Scheduled jobs: recreated through pg_cron, quoted safely, paused in the restore test.
    const cronData = [
      "COPY cron.job (jobid, schedule, command, nodename, nodeport, database, username, active, jobname) FROM stdin;",
      "1\t* * * * *\tselect 'it''s'\\nfrom x\tlocalhost\t5432\tpostgres\tpostgres\tt\tepe-tick",
      "2\t0 3 * * *\tselect 2\tlocalhost\t5432\tpostgres\tpostgres\tf\tepe-paused",
      "3\t0 4 * * *\tselect 3\tlocalhost\t5432\tpostgres\tsomeone_else\tt\tother",
      "\\.",
    ].join("\n");
    const live = spawnSync("python3", [script, "cron-sql"], { input: cronData, encoding: "utf8" });
    assert.equal(live.status, 0, live.stderr);
    assert.match(live.stdout, /select cron\.unschedule\(jobid\) from cron\.job where username = current_user;/);
    assert.ok(live.stdout.includes("select cron.schedule_in_database('epe-tick', '* * * * *', 'select ''it''''s''\nfrom x', current_database(), null, true);"));
    assert.ok(live.stdout.includes("'epe-paused', '0 3 * * *', 'select 2', current_database(), null, false);"));
    assert.doesNotMatch(live.stdout, /'other'/);
    const testRun = spawnSync("python3", [script, "cron-sql", "--inactive"], { input: cronData, encoding: "utf8" });
    assert.equal(testRun.status, 0, testRun.stderr);
    assert.doesNotMatch(testRun.stdout, /, true\);/, "the restore test never starts jobs");
    // The test compares only what comes back, and lists the Supabase service tables it left alone.
    const drillScript = root + "scripts/ops/restore_drill.py";
    writeFileSync(join(dir, "expected.json"), JSON.stringify({ "public.profiles": 2, "archive.forum_posts": 1, "auth.users": 2, "auth.identities": 2, "auth.schema_migrations": 80, "cron.job": 2, "net._http_response": 0 }));
    const split = spawnSync("python3", [drillScript, "restorable", join(dir, "expected.json"), join(dir, "plan.json"), join(dir, "left.json")], { encoding: "utf8" });
    assert.equal(split.status, 0, split.stderr);
    assert.deepEqual(Object.keys(JSON.parse(split.stdout)).sort(), ["archive.forum_posts", "auth.identities", "auth.users", "cron.job", "public.profiles"]);
    writeFileSync(join(dir, "restorable.json"), split.stdout);
    writeFileSync(join(dir, "actual.tsv"), "archive.forum_posts\t1\nauth.identities\t2\nauth.users\t2\ncron.job\t2\npublic.profiles\t2\n");
    const compared = spawnSync("python3", [drillScript, "compare", join(dir, "restorable.json"), join(dir, "actual.tsv"), join(dir, "left.json")], { encoding: "utf8" });
    assert.equal(compared.status, 0, compared.stderr);
    const result = JSON.parse(compared.stdout);
    assert.equal(result.ok, true);
    assert.deepEqual(result.left_out, { "auth.schema_migrations": 80 });
    assert.match(result.detail, /Left to Supabase as designed: 1 of its own service tables \(80 rows/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a restore into an empty project skips drops of tables that are not there yet, and never shows row data", { skip: spawnSync("python3", ["--version"]).status !== 0 }, () => {
  const script = root + "scripts/ops/restore_plan.py";
  const sql = [
    "SET client_encoding = 'UTF8';",
    "DROP POLICY IF EXISTS tourism_staff_queue ON public.tourism_submissions;",
    "DROP TRIGGER IF EXISTS auth_user_autoprofile ON auth.users;",
    "DROP POLICY IF EXISTS \"it's\" ON public.\"Odd\";",
    "DROP TABLE IF EXISTS public.tourism_submissions;",
    "--",
    "-- Data for Name: notes; Type: TABLE DATA; Schema: public; Owner: -",
    "--",
    "COPY public.notes (body) FROM stdin;",
    "DROP POLICY IF EXISTS x ON public.y;",
    "CREATE TABLE secret (a@b.test)",
    "\\.",
    "CREATE INDEX notes_idx ON public.notes USING btree (body);",
    "",
  ].join("\n");
  const guarded = spawnSync("python3", [script, "guard-drops"], { input: sql, encoding: "utf8" });
  assert.equal(guarded.status, 0, guarded.stderr);
  const lines = guarded.stdout.split("\n");
  assert.equal(lines[1], "do $restore$ begin if pg_catalog.to_regclass('public.tourism_submissions') is not null then execute 'DROP POLICY IF EXISTS tourism_staff_queue ON public.tourism_submissions'; end if; end $restore$;");
  assert.match(lines[2], /to_regclass\('auth\.users'\)/);
  assert.equal(lines[3], "do $restore$ begin if pg_catalog.to_regclass('public.\"Odd\"') is not null then execute 'DROP POLICY IF EXISTS \"it''s\" ON public.\"Odd\"'; end if; end $restore$;");
  assert.equal(lines[4], "DROP TABLE IF EXISTS public.tourism_submissions;");
  // After the archive's first entry header nothing changes, row data included.
  assert.equal(lines.slice(5).join("\n"), sql.split("\n").slice(5).join("\n"));
  const dir = mkdtempSync(join(tmpdir(), "restore-at-"));
  try {
    writeFileSync(join(dir, "restore.sql"), sql);
    const at = (line) => spawnSync("python3", [script, "statement-at", join(dir, "restore.sql"), String(line)], { encoding: "utf8" }).stdout.trim();
    assert.equal(at(2), "DROP POLICY IF EXISTS tourism_staff_queue ON public.tourism_submissions;");
    assert.equal(at(10), "", "a row that looks like SQL is still a row");
    assert.equal(at(11), "", "a row that looks like SQL is still a row");
    assert.equal(at(13), "CREATE INDEX notes_idx ON public.notes USING btree (body);");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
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
