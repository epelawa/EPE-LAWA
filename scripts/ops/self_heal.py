#!/usr/bin/env python3
"""Runs the database self-check (public.ops_self_heal) and reports the result.

The database already runs the same check every 30 minutes on its own
(pg_cron job epe-ops-self-heal). This script is the second, independent path:
the nightly "DB backup to R2" workflow calls it, so a broken pg_cron (or a
self-check that keeps finding problems) shows up as a red workflow run and in
the run summary, not only inside the database.

What the check repairs by itself:
  - read grants the apps depend on (public.ops_expected_grants; SELECT only)
  - the owner accounts stay active staff
  - active staff get a member profile (needed to comment)
  - storage jobs / AI runs stuck for 2 hours are closed; dead scheduled pushes requeued
  - the site's scheduled jobs are switched back on
  - permissions the database checks exist in the capabilities list
What it only reports (a person decides): row policies with no grant, missing
scheduled jobs, jobs failing repeatedly, push/email queues stuck for a day.

Usage:
  DATABASE_URL=... python3 scripts/ops/self_heal.py           # run and report
  python3 scripts/ops/self_heal.py --report result.json        # format a saved result

Exit code: 0 when nothing is left for a person, 1 when problems remain,
2 when the check could not run. Standard library only (needs psql on PATH).
"""
import json
import os
import subprocess
import sys

QUERY = "select public.ops_self_heal('workflow')::text;"

DESCRIBE = {
    "grant": "Re-applied a missing read grant",
    "owner_reactivated": "Re-activated an owner account",
    "staff_profile_created": "Created a member profile for a staff account",
    "member_profile_created": "Created missing member profiles (needed to comment and vote)",
    "storage_jobs_closed": "Closed stuck storage jobs",
    "ai_runs_closed": "Closed stuck AI runs",
    "scheduled_pushes_requeued": "Requeued scheduled pushes",
    "cron_reenabled": "Switched a scheduled job back on",
    "capabilities_added": "Added missing permissions to the list",
    "policy_without_grant": "A row policy can never apply (no grant)",
    "grant_table_missing": "An expected table no longer exists",
    "staff_profile_failed": "Could not create a staff member profile",
    "member_profile_failed": "Could not create a member profile",
    "member_push_stuck": "Member pushes stuck for over a day",
    "auth_email_stuck": "Sign-in emails stuck for over a day",
    "cron_missing": "A scheduled job is missing",
    "cron_failing": "A scheduled job keeps failing",
}

DETAIL_KEYS = ("table", "role", "job", "count", "failures_day", "columns", "error")


def describe(item):
    kind = str(item.get("kind", "unknown"))
    parts = []
    for key in DETAIL_KEYS:
        if key in item:
            value = item[key]
            if isinstance(value, list):
                value = ",".join(str(v) for v in value)
            parts.append(f"{key}={value}")
    text = DESCRIBE.get(kind, kind)
    return f"{text} ({'; '.join(parts)})" if parts else text


def render(result):
    """Markdown summary for the workflow page."""
    repaired = result.get("repaired") or []
    problems = result.get("problems") or []
    lines = ["## Database self-check", ""]
    if not repaired and not problems:
        lines.append("Everything checked out. Nothing needed fixing.")
    if repaired:
        lines.append(f"### Fixed automatically ({len(repaired)})")
        lines += [f"- {describe(item)}" for item in repaired]
        lines.append("")
    if problems:
        lines.append(f"### Needs a person ({len(problems)})")
        lines += [f"- {describe(item)}" for item in problems]
        lines.append("")
    return "\n".join(lines).rstrip() + "\n"


def parse(text):
    data = json.loads(text)
    if not isinstance(data, dict) or "problems" not in data or "repaired" not in data:
        raise ValueError("unexpected self-check result")
    return data


def run_check(database_url):
    completed = subprocess.run(
        ["psql", database_url, "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-c", QUERY],
        capture_output=True, text=True, timeout=120, check=False,
    )
    if completed.returncode != 0:
        # Never echo the connection string.
        message = completed.stderr.replace(database_url, "<DATABASE_URL>").strip()
        raise RuntimeError(message or f"psql exited with {completed.returncode}")
    return parse(completed.stdout.strip())


def write_summary(markdown):
    path = os.environ.get("GITHUB_STEP_SUMMARY")
    if path:
        with open(path, "a", encoding="utf-8") as handle:
            handle.write(markdown)


def main(argv):
    try:
        if len(argv) == 3 and argv[1] == "--report":
            with open(argv[2], encoding="utf-8") as handle:
                result = parse(handle.read())
        elif len(argv) == 1:
            database_url = os.environ.get("DATABASE_URL", "")
            if not database_url:
                print("::error::DATABASE_URL is not set", file=sys.stderr)
                return 2
            result = run_check(database_url)
        else:
            print(__doc__, file=sys.stderr)
            return 2
    except Exception as error:  # noqa: BLE001 - report any failure plainly
        print(f"::error::Self-check could not run: {error}", file=sys.stderr)
        return 2

    markdown = render(result)
    print(markdown)
    write_summary(markdown)
    for item in result.get("problems") or []:
        print(f"::warning::{describe(item)}")
    return 1 if result.get("problems") else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
