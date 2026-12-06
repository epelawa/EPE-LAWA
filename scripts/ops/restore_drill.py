#!/usr/bin/env python3
"""Helpers for the weekly restore test (.github/workflows/db-restore-drill.yml).

  expected   < data.sql      -> JSON {"schema.table": rows} counted from the
                                archive's own COPY blocks (pg_restore -a -f -)
  count-sql  expected.json   -> one SQL query that counts the same tables in
                                the restored database (tab-separated output)
  compare    expected.json actual.tsv -> JSON result: ok, tables, rows,
                                mismatches (missing tables or different counts)

The archive is the source of truth: every table the backup holds must exist
after the restore with exactly the same number of rows. Standard library only.
"""
import json
import re
import sys

COPY_LINE = re.compile(r'^COPY (?P<name>(?:"(?:[^"]|"")+"|[^\s."]+)\.(?:"(?:[^"]|"")+"|[^\s."(]+)) (?:\(.*\) )?FROM stdin;$')


def expected_counts(lines):
    """Rows per table in plain pg_restore data output (one COPY row per line)."""
    counts = {}
    current = None
    for raw in lines:
        line = raw.rstrip("\n")
        if current is None:
            match = COPY_LINE.match(line)
            if match:
                current = match.group("name")
                counts[current] = counts.get(current, 0)
            continue
        if line == "\\.":
            current = None
        else:
            counts[current] += 1
    if current is not None:
        raise ValueError(f"archive data for {current} ended without a terminator")
    return counts


def count_sql(expected):
    """Count every expected table; a table that is missing reports -1."""
    if not expected:
        return "select 'none', 0 where false;"
    parts = []
    for name in sorted(expected):
        literal = name.replace("'", "''")
        parts.append(
            f"select '{literal}', case when to_regclass('{literal}') is null then -1 "
            f"else (xpath('/row/c/text()', query_to_xml('select count(*) as c from {literal}', false, true, '')))[1]::text::bigint end"
        )
    return "\nunion all\n".join(parts) + ";"


def parse_actual(text):
    actual = {}
    for line in text.splitlines():
        if not line.strip():
            continue
        name, _, value = line.rpartition("\t")
        actual[name] = int(value)
    return actual


def compare(expected, actual):
    mismatches = []
    for name in sorted(expected):
        got = actual.get(name, -1)
        if got != expected[name]:
            mismatches.append({"table": name, "expected": expected[name], "restored": got})
    rows = sum(max(actual.get(name, 0), 0) for name in expected)
    ok = bool(expected) and not mismatches
    if not expected:
        detail = "The archive held no table data."
    elif mismatches:
        missing = sum(1 for m in mismatches if m["restored"] < 0)
        detail = f"{len(mismatches)} of {len(expected)} tables differ from the archive ({missing} missing)."
    else:
        detail = f"All {len(expected)} tables restored with the archive's exact row counts ({rows} rows)."
    return {"ok": ok, "tables": len(expected), "rows": rows, "mismatches": mismatches[:50], "detail": detail}


def main(argv):
    if len(argv) < 2:
        print(__doc__, file=sys.stderr)
        return 2
    command = argv[1]
    if command == "expected":
        json.dump(expected_counts(sys.stdin), sys.stdout, sort_keys=True)
        return 0
    if command == "count-sql":
        with open(argv[2], encoding="utf-8") as handle:
            print(count_sql(json.load(handle)))
        return 0
    if command == "compare":
        with open(argv[2], encoding="utf-8") as handle:
            expected = json.load(handle)
        with open(argv[3], encoding="utf-8") as handle:
            actual = parse_actual(handle.read())
        json.dump(compare(expected, actual), sys.stdout)
        return 0
    print(f"unknown command {command}", file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
