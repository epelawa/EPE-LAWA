// Turn 87: staff read grants, the database self-check (pg_cron + nightly
// workflow job + scripts/ops/self_heal.py), profile repair for comments.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (path) => readFileSync(root + path, "utf8");
const grants = read("backend/supabase/migrations/20270104090000_staff_read_grants_and_self_heal.sql");
const profiles = read("backend/supabase/migrations/20270105090000_member_profile_self_heal.sql");

test("self-check migration grants staff reads and keeps comment votes private", () => {
  for (const table of ["business_claims", "job_applications", "topic_follows", "site_polls", "site_poll_options", "site_poll_votes", "business_contact_clicks"]) {
    assert.match(grants, new RegExp(`\\b${table}\\b`), `${table} must be covered`);
  }
  assert.match(grants, /revoke [^;]*on (table )?public\.comment_votes from anon/i, "anon must not read who voted");
  assert.match(grants, /create table if not exists public\.ops_self_heal_runs/i);
  assert.match(grants, /create table if not exists public\.ops_expected_grants/i);
});

test("ops_self_heal is service-role only and the latest version repairs member profiles", () => {
  for (const sql of [grants, profiles]) {
    assert.match(sql, /revoke all on function public\.ops_self_heal\(text\) from public, anon, authenticated;/);
    assert.match(sql, /grant execute on function public\.ops_self_heal\(text\) to service_role;/);
    assert.match(sql, /security definer\s+set search_path = ''/);
  }
  assert.match(profiles, /'member_profile_created'/);
  assert.match(profiles, /u\.id is distinct from v_actor/, "the AI actor account must not get a member profile");
  assert.match(profiles, /limit 200/, "one run must stay bounded");
  assert.ok(profiles.includes("(?:has|require)_capability"), "capability scan must also read require_capability");
  // Same function plus the new step: every older repair is still there.
  for (const kind of ["grant", "owner_reactivated", "staff_profile_created", "storage_jobs_closed", "ai_runs_closed", "scheduled_pushes_requeued", "cron_reenabled", "capabilities_added", "policy_without_grant", "cron_missing", "cron_failing"]) {
    assert.ok(profiles.includes(`'${kind}'`), `latest ops_self_heal lost ${kind}`);
  }
});

test("pg_cron job is scheduled before the first run so it never reports itself missing", () => {
  const schedule = grants.indexOf("cron.schedule('epe-ops-self-heal'");
  const firstRun = grants.lastIndexOf("perform public.ops_self_heal('manual')");
  assert.ok(schedule > 0 && firstRun > schedule);
  assert.match(grants, /'23,53 \* \* \* \*'/);
});

test("nightly workflow runs the self-check after the backup, pinned and secret-guarded", () => {
  const workflow = read(".github/workflows/db-backup.yml");
  const job = workflow.slice(workflow.indexOf("  self-heal:"));
  assert.match(job, /needs: backup/);
  assert.match(job, /if: always\(\)/);
  assert.match(job, /actions\/checkout@[0-9a-f]{40}/, "actions must be pinned to a commit");
  assert.match(job, /DATABASE_URL: \$\{\{ secrets\.DATABASE_URL \}\}/);
  assert.match(job, /python3 scripts\/ops\/self_heal\.py/);
});

function runReport(result) {
  const dir = mkdtempSync(join(tmpdir(), "self-heal-"));
  try {
    const file = join(dir, "result.json");
    const summary = join(dir, "summary.md");
    writeFileSync(file, typeof result === "string" ? result : JSON.stringify(result));
    const run = spawnSync("python3", [root + "scripts/ops/self_heal.py", "--report", file], {
      encoding: "utf8",
      env: { ...process.env, GITHUB_STEP_SUMMARY: summary, DATABASE_URL: "" },
    });
    let written = "";
    try { written = readFileSync(summary, "utf8"); } catch { /* not written */ }
    return { status: run.status, stdout: run.stdout, stderr: run.stderr, summary: written };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("self_heal.py: clean result exits 0 and says so", () => {
  const run = runReport({ ok: true, repaired: [], problems: [] });
  assert.equal(run.status, 0);
  assert.match(run.summary, /Everything checked out/);
});

test("self_heal.py: repairs are listed in plain words and still exit 0", () => {
  const run = runReport({ ok: true, repaired: [{ kind: "member_profile_created", count: 2 }, { kind: "grant", table: "site_polls", role: "authenticated" }], problems: [] });
  assert.equal(run.status, 0);
  assert.match(run.summary, /Fixed automatically \(2\)/);
  assert.match(run.summary, /Created missing member profiles/);
  assert.match(run.summary, /site_polls/);
});

test("self_heal.py: problems turn the job red with warnings", () => {
  const run = runReport({ ok: false, repaired: [], problems: [{ kind: "cron_missing", job: "epe-member-push-tick" }] });
  assert.equal(run.status, 1);
  assert.match(run.summary, /Needs a person \(1\)/);
  assert.match(run.stdout, /::warning::.*epe-member-push-tick/);
});

test("self_heal.py: unreadable result or missing secret exits 2", () => {
  assert.equal(runReport("not json").status, 2);
  assert.equal(runReport({ something: "else" }).status, 2);
  const missing = spawnSync("python3", [root + "scripts/ops/self_heal.py"], { encoding: "utf8", env: { ...process.env, DATABASE_URL: "" } });
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /DATABASE_URL/);
});

test("mobile comments API makes sure the member profile exists before writing", () => {
  const route = read("frontend/apps/main/app/api/mobile/comments/route.ts");
  const ensure = route.indexOf('db.rpc("ensure_my_profile")');
  assert.ok(ensure > 0, "comments API must call ensure_my_profile");
  assert.ok(ensure < route.indexOf('if (action === "vote")'), "before votes");
  assert.ok(ensure < route.indexOf('if (action === "post")'), "before posts");
});

test("self-check kinds have plain-language labels everywhere they are shown", () => {
  for (const path of ["frontend/apps/main/lib/ops-overview.ts", "frontend/apps/mobile/src/features/admin/ops.ts", "scripts/ops/self_heal.py"]) {
    const source = read(path);
    for (const kind of ["member_profile_created", "member_profile_failed", "staff_profile_created", "cron_missing"]) {
      assert.ok(source.includes(kind), `${path} has no label for ${kind}`);
    }
  }
});

test("Backups desk reads the self-check result defensively", async () => {
  const { readSelfHeal, selfHealSummary, selfHealItemText } = await import("../apps/main/lib/ops-overview.ts");
  assert.equal(readSelfHeal(null), null);
  assert.equal(readSelfHeal({ repaired: [] }), null, "no run time means no run");
  const run = readSelfHeal({ ran_at: "2027-01-05T09:23:00Z", source: "cron", repaired: [{ kind: "member_profile_created", count: 3 }], problems: "nope", repairs_week: "4" });
  assert.equal(run.repaired[0].text, "Created missing member profiles (needed to comment and vote) (3)");
  assert.deepEqual(run.problems, []);
  assert.equal(selfHealSummary(run).tone, "success");
  assert.equal(selfHealSummary(null).tone, "warning");
  assert.equal(selfHealSummary({ ...run, problems: [{ kind: "cron_missing", text: "x" }] }).tone, "danger");
});
