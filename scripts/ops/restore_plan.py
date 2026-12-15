#!/usr/bin/env python3
"""Decide what a Supabase restore may replay (scripts/ops/restore_db.sh).

A nightly backup (db-backup.yml) is a full pg_dump of the database, so it also
holds objects that Supabase itself owns: its event triggers, the auth, storage,
realtime and cron internals, and extensions. The restore runs as the project's
`postgres` role, which may not drop or recreate those, so replaying the whole
archive with --clean stops at the first one ("must be owner of event trigger
pgrst_drop_watch"). This script reads the archive's table of contents and keeps
only what belongs to the app, the way Supabase documents a restore:

  * the app's schemas (public, plus every schema the app role owns other than
    `extensions`) are dropped and recreated in full, data included;
  * extensions are created when missing and never dropped (prelude);
  * account and file records (auth.*, storage.*) are data only: the tables
    belong to Supabase's services, so they are emptied and refilled, and only
    those the restoring role may write (checked live in the target database);
  * the app's own triggers and policies on Supabase tables (auth_user_autoprofile
    on auth.users, chat policies on storage.objects and realtime.messages) are
    recreated with the app;
  * scheduled jobs are recreated through cron.schedule_in_database (cron-sql),
    because only pg_cron may write cron.job;
  * event triggers and publications owned by Supabase are left alone;
  * service bookkeeping (auth.schema_migrations, storage.migrations, realtime,
    net, vault, cron history) is never replayed.

Commands (standard library only):

  plan  --toc TOC --schema-sql SQL --target TSV --out DIR [--app-role postgres]
        Writes DIR/restore.list (pg_restore -L list for the --clean replay),
        DIR/extensions.list (extensions, replayed without --clean first),
        DIR/prelude.sql (publications, then emptying the data-only tables) and
        DIR/plan.json (what is restored, what is skipped and why).
  cron-sql [--inactive] [--app-role postgres] < pg_restore -a -n cron -t job -f -
        SQL that makes the app role's scheduled jobs match the archive.
  guard-drops < pg_restore --clean script > script
        Makes the --clean drops of policies, triggers and rules skip a table that
        does not exist yet (Supabase's supautils looks the table up before IF
        EXISTS applies, so a restore into an empty project would stop). Only the
        drop phase, before the archive's first "-- Name:" header, is touched;
        everything after it, row data included, passes through byte for byte.
  statement-at SCRIPT LINE
        The schema statement on LINE of a restore script, for the error report;
        prints nothing for a line inside a COPY block (row data).
  bootstrap-list --toc TOC --schema-sql SQL [--app-role postgres]
        Restore test only: Supabase's own auth/storage/realtime tables as the
        archive has them, so a throwaway database looks like a real project
        whose services have already set up their tables.
"""
import argparse
import json
import os
import re
import sys

# Header entries every pg_restore script needs; harmless SET statements.
HEADER_TYPES = {"ENCODING", "STDSTRINGS", "SEARCHPATH"}
# Longest first, so "TABLE DATA" wins over "TABLE".
KNOWN_TYPES = sorted(
    [
        "ACCESS METHOD", "ACL", "AGGREGATE", "BLOB", "BLOB METADATA", "BLOBS", "CAST", "CHECK CONSTRAINT",
        "COLLATION", "COMMENT", "CONSTRAINT", "CONVERSION", "DATABASE", "DATABASE PROPERTIES", "DEFAULT",
        "DEFAULT ACL", "DOMAIN", "ENCODING", "EVENT TRIGGER", "EXTENSION", "FK CONSTRAINT",
        "FOREIGN DATA WRAPPER", "FOREIGN SERVER", "FOREIGN TABLE", "FUNCTION", "INDEX", "INDEX ATTACH",
        "LARGE OBJECT", "MATERIALIZED VIEW", "MATERIALIZED VIEW DATA", "OPERATOR", "OPERATOR CLASS",
        "OPERATOR FAMILY", "POLICY", "PROCEDURE", "PROCEDURAL LANGUAGE", "PUBLICATION", "PUBLICATION TABLE",
        "PUBLICATION TABLES IN SCHEMA", "ROW SECURITY", "RULE", "SCHEMA", "SEARCHPATH", "SECURITY LABEL",
        "SEQUENCE", "SEQUENCE OWNED BY", "SEQUENCE SET", "SERVER", "STATISTICS", "STATISTICS DATA",
        "STDSTRINGS", "SUBSCRIPTION", "SUBSCRIPTION TABLE", "TABLE", "TABLE ATTACH", "TABLE DATA",
        "TEXT SEARCH CONFIGURATION", "TEXT SEARCH DICTIONARY", "TEXT SEARCH PARSER", "TEXT SEARCH TEMPLATE",
        "TRANSFORM", "TRIGGER", "TYPE", "USER MAPPING", "VIEW",
    ],
    key=len,
    reverse=True,
)
# Supabase schemas whose rows are the project's own data (accounts, file records).
DATA_SCHEMAS = ("auth", "storage")
# Kept by Supabase's services themselves; replaying them would confuse the service.
NEVER_DATA = {"auth.schema_migrations", "storage.migrations"}
# Supabase schemas whose tables the restore test rebuilds before the real replay.
BOOTSTRAP_SCHEMAS = ("auth", "storage", "realtime")
BOOTSTRAP_TYPES = {
    "AGGREGATE", "CHECK CONSTRAINT", "COMMENT", "CONSTRAINT", "DEFAULT", "DOMAIN", "FK CONSTRAINT", "FUNCTION",
    "INDEX", "INDEX ATTACH", "MATERIALIZED VIEW", "POLICY", "PROCEDURE", "ROW SECURITY", "SEQUENCE",
    "SEQUENCE OWNED BY", "TABLE", "TABLE ATTACH", "TRIGGER", "TYPE", "VIEW",
}
# Postgres refuses these names unquoted; pg_restore -l prints them bare.
ENTRY = re.compile(r"^(?P<id>\d+); (?P<cls>\d+) (?P<oid>\d+) (?P<rest>.*)$")
HEADER = re.compile(r"^-- (?:Data for )?Name: (?P<name>.*); Type: (?P<type>[A-Z ]+); Schema: (?P<schema>[^;]*); Owner: .*$")


class Entry:
    __slots__ = ("line", "id", "type", "schema", "name", "owner")

    def __init__(self, line, entry_id, kind, schema, name, owner):
        self.line, self.id, self.type, self.schema, self.name, self.owner = line, entry_id, kind, schema, name, owner

    @property
    def table(self):
        """Table an entry hangs off (TABLE DATA, TRIGGER, POLICY, ... print "table name")."""
        return self.name.split(" ", 1)[0]


def parse_toc(text):
    """pg_restore -l lines -> entries. Comment lines are dropped."""
    entries = []
    for raw in text.splitlines():
        line = raw.rstrip("\n")
        if not line or line.startswith(";"):
            continue
        match = ENTRY.match(line)
        if not match:
            raise ValueError(f"unexpected table-of-contents line: {line[:120]}")
        rest = match.group("rest")
        kind = next((k for k in KNOWN_TYPES if rest.startswith(k + " ")), None)
        if kind is None:
            raise ValueError(f"unknown entry type in: {line[:120]}")
        rest = rest[len(kind) + 1:]
        schema, _, rest = rest.partition(" ")
        # The owner is the last word; extensions and a few others print none (trailing space).
        if rest.endswith(" "):
            name, owner = rest[:-1], ""
        else:
            name, _, owner = rest.rpartition(" ")
            if not name:
                name, owner = owner, ""
        entries.append(Entry(line, match.group("id"), kind, schema, name, owner))
    return entries


def parse_schema_sql(text):
    """pg_restore -s -f - output -> {(type, schema, name): sql} using its '-- Name:' headers."""
    blocks, key, lines = {}, None, []
    for raw in text.splitlines():
        header = HEADER.match(raw)
        if header:
            if key:
                blocks[key] = "\n".join(lines)
            key, lines = (header.group("type"), header.group("schema"), header.group("name")), []
        elif key:
            lines.append(raw)
    if key:
        blocks[key] = "\n".join(lines)
    return blocks


def app_schemas(entries, app_role):
    owned = {e.name for e in entries if e.type == "SCHEMA" and e.owner == app_role}
    return {"public"} | (owned - {"extensions"})


def runs_app_code(sql, schemas):
    """True when SQL calls into or reads from one of the app's schemas."""
    return any(re.search(r"(?<![\w$])\"?%s\"?\." % re.escape(s), sql) for s in schemas)


def is_app_object_on_platform_table(entry, schemas, schema_sql):
    """The app's own triggers and policies attached to Supabase tables."""
    if entry.type == "TRIGGER":
        sql = schema_sql.get(("TRIGGER", entry.schema, entry.name), "")
        call = re.search(r"EXECUTE (?:FUNCTION|PROCEDURE) (.+?)\(", sql)
        return bool(call) and runs_app_code(call.group(1) + "(", schemas)
    if entry.type == "POLICY":
        # Supabase ships no policies on these tables; cron's own policies stay with pg_cron.
        return entry.schema in BOOTSTRAP_SCHEMAS
    return False


def parse_target(text):
    """psql -At output of the target probe: kind<TAB>value, one per line.

    table/sequence: schema.name the restoring role may refill; fk: child>parent.
    """
    tables, sequences, fks = set(), set(), set()
    for line in text.splitlines():
        kind, _, value = line.strip().partition("\t")
        if kind == "table":
            tables.add(value)
        elif kind == "sequence":
            sequences.add(value)
        elif kind == "fk":
            child, _, parent = value.partition(">")
            fks.add((child, parent))
    return tables, sequences, fks


def parents_first(names, fks):
    """Order tables so every foreign-key parent loads before its children (stable)."""
    names = list(names)
    wanted = set(names)
    parents = {n: {p for c, p in fks if c == n and p in wanted and p != n} for n in names}
    ordered, placed = [], set()
    while len(ordered) < len(names):
        ready = [n for n in names if n not in placed and parents[n] <= placed]
        if not ready:  # a cycle: keep the archive's order for the rest
            ready = [n for n in names if n not in placed]
        for n in ready:
            ordered.append(n)
            placed.add(n)
    return ordered


def plan(entries, schema_sql, writable_tables, writable_sequences, app_role, fks=()):
    schemas = app_schemas(entries, app_role)
    keep, extensions, skipped = [], [], []
    data_tables, emptied, publications = [], [], []
    event_triggers_kept = set()

    def skip(entry, why):
        skipped.append({"entry": f"{entry.type} {entry.schema} {entry.name}".strip(), "why": why})

    for e in entries:
        if e.type == "EVENT TRIGGER" and e.owner == app_role:
            event_triggers_kept.add(e.name)
    for e in entries:
        qualified = f"{e.schema}.{e.table}"
        if e.type in HEADER_TYPES:
            keep.append(e)
        elif e.type == "EXTENSION":
            extensions.append(e)
        elif e.type == "SCHEMA":
            if e.name in schemas and e.name != "public":
                keep.append(e)
            else:
                skip(e, "schema set up by Supabase")
        elif e.type == "EVENT TRIGGER":
            if e.name in event_triggers_kept:
                keep.append(e)
            else:
                skip(e, f"event trigger owned by {e.owner or 'Supabase'}")
        elif e.type == "PUBLICATION":
            if e.owner == app_role:
                publications.append(e.name)
            else:
                skip(e, f"publication owned by {e.owner or 'Supabase'}")
        elif e.type == "PUBLICATION TABLE":
            publication = e.name.split(" ", 1)[0]
            owner_ok = any(p.type == "PUBLICATION" and p.name == publication and p.owner == app_role for p in entries)
            if e.schema in schemas and owner_ok:
                keep.append(e)
            else:
                skip(e, "publication membership managed by Supabase")
        elif e.type == "COMMENT" and e.schema == "-":
            target_kind, _, target = e.name.partition(" ")
            if target_kind == "SCHEMA" and target in schemas and target != "public":
                keep.append(e)
            elif e.name.startswith("EVENT TRIGGER ") and e.name[len("EVENT TRIGGER "):] in event_triggers_kept:
                keep.append(e)
            else:
                skip(e, "comment on an object Supabase owns")
        elif e.type in ("ACL", "DEFAULT ACL", "DATABASE", "DATABASE PROPERTIES"):
            skip(e, "privileges and database settings are not replayed")
        elif e.schema in schemas:
            keep.append(e)
            if e.type == "TABLE DATA":
                data_tables.append(qualified)
        elif e.type == "TABLE DATA" and qualified == "cron.job":
            skip(e, "recreated through cron.schedule_in_database")
        elif e.type == "TABLE DATA" and e.schema in DATA_SCHEMAS and qualified not in NEVER_DATA:
            if qualified in writable_tables:
                keep.append(e)
                data_tables.append(qualified)
                emptied.append(qualified)
            else:
                skip(e, "the restoring role may not write this Supabase table")
        elif e.type == "SEQUENCE SET" and e.schema in DATA_SCHEMAS:
            if f"{e.schema}.{e.name}" in writable_sequences:
                keep.append(e)
            else:
                skip(e, "the restoring role may not set this Supabase sequence")
        elif e.type in ("TRIGGER", "POLICY") and is_app_object_on_platform_table(e, schemas, schema_sql):
            keep.append(e)
        else:
            skip(e, "owned and maintained by Supabase")

    # Supabase's tables keep their foreign keys while rows load (unlike the app's,
    # whose keys are added after the data), so their rows go parents first.
    refilled = set(emptied)
    slots = [i for i, e in enumerate(keep) if e.type == "TABLE DATA" and f"{e.schema}.{e.table}" in refilled]
    by_name = {f"{keep[i].schema}.{keep[i].table}": keep[i] for i in slots}
    for i, name in zip(slots, parents_first([f"{keep[i].schema}.{keep[i].table}" for i in slots], fks)):
        keep[i] = by_name[name]

    prelude = ["-- Generated by scripts/ops/restore_plan.py"]
    for name in sorted(set(publications)):
        prelude.append(
            "do $restore$ begin if not exists (select 1 from pg_catalog.pg_publication where pubname = "
            f"{literal(name)}) then execute format('create publication %I', {literal(name)}); end if; end $restore$;"
        )
    if emptied:
        targets = ", ".join(quote_qualified(name) for name in sorted(set(emptied)))
        # CASCADE reaches only the app's tables (dropped and recreated next) and the other emptied tables.
        prelude.append(f"truncate table {targets} cascade;")

    summary = {
        "app_schemas": sorted(schemas),
        "data_tables": sorted(set(data_tables)),
        "emptied_platform_tables": sorted(set(emptied)),
        "extensions": [e.name for e in extensions],
        "publications": sorted(set(publications)),
        "kept_entries": len(keep),
        "skipped": skipped,
    }
    return keep, extensions, "\n".join(prelude) + "\n", summary


def quote_ident(name):
    return name if re.fullmatch(r"[a-z_][a-z0-9_]*", name) else '"' + name.replace('"', '""') + '"'


def quote_qualified(name):
    schema, _, table = name.partition(".")
    return f"{quote_ident(schema)}.{quote_ident(table)}"


def bootstrap_list(entries, schema_sql, app_role):
    schemas = app_schemas(entries, app_role)
    keep = []
    for e in entries:
        if e.schema not in BOOTSTRAP_SCHEMAS or e.type not in BOOTSTRAP_TYPES:
            continue
        if e.type in ("TRIGGER", "POLICY") and is_app_object_on_platform_table(e, schemas, schema_sql):
            continue  # the app's own; the real replay recreates it
        keep.append(e)
    return keep


COPY_LINE = re.compile(r"^COPY (?P<table>\S+) \((?P<cols>[^)]*)\) FROM stdin;$")
UNESCAPE = {"b": "\b", "f": "\f", "n": "\n", "r": "\r", "t": "\t", "v": "\v", "\\": "\\"}


def copy_field(raw):
    if raw == "\\N":
        return None
    out, i = [], 0
    while i < len(raw):
        ch = raw[i]
        if ch == "\\" and i + 1 < len(raw):
            nxt = raw[i + 1]
            if nxt in UNESCAPE:
                out.append(UNESCAPE[nxt])
                i += 2
                continue
            octal = re.match(r"[0-7]{1,3}", raw[i + 1:])
            if octal:
                out.append(chr(int(octal.group(0), 8)))
                i += 1 + len(octal.group(0))
                continue
            out.append(nxt)
            i += 2
            continue
        out.append(ch)
        i += 1
    return "".join(out)


def read_cron_jobs(lines):
    jobs, columns, inside = [], None, False
    for raw in lines:
        line = raw.rstrip("\n")
        if not inside:
            match = COPY_LINE.match(line)
            if match and match.group("table") == "cron.job":
                columns = [c.strip().strip('"') for c in match.group("cols").split(",")]
                inside = True
            continue
        if line == "\\.":
            inside = False
            continue
        values = [copy_field(v) for v in line.split("\t")]
        if len(values) != len(columns):
            raise ValueError("cron.job row does not match its column list")
        jobs.append(dict(zip(columns, values)))
    if inside:
        raise ValueError("cron.job data ended without a terminator")
    return jobs


def literal(value):
    return "null" if value is None else "'" + value.replace("'", "''") + "'"


def cron_sql(jobs, app_role, inactive):
    out = [
        "-- Generated by scripts/ops/restore_plan.py: scheduled jobs as the archive has them.",
        "select cron.unschedule(jobid) from cron.job where username = current_user;",
    ]
    restored, skipped = 0, 0
    for job in sorted(jobs, key=lambda j: int(j.get("jobid") or 0)):
        if (job.get("username") or app_role) != app_role:
            skipped += 1
            continue
        name = job.get("jobname") or f"restored-job-{job.get('jobid')}"
        active = "false" if inactive or job.get("active") == "f" else "true"
        out.append(
            "select cron.schedule_in_database("
            f"{literal(name)}, {literal(job['schedule'])}, {literal(job['command'])}, current_database(), null, {active});"
        )
        restored += 1
    out.append(f"-- {restored} job(s) restored, {skipped} owned by other roles left out.")
    return "\n".join(out) + "\n", restored


GUARDED_DROP = re.compile(rb"^DROP (POLICY|TRIGGER|RULE) IF EXISTS .+ ON (?P<table>(?:\"(?:[^\"]|\"\")+\"|[^\s.\"]+)\.(?:\"(?:[^\"]|\"\")+\"|[^\s.\";]+));\n?$")
FIRST_ENTRY = re.compile(rb"^-- (?:Data for )?Name: ")


def guard_drops(source, sink):
    in_drops = True
    for line in source:
        if in_drops and FIRST_ENTRY.match(line):
            in_drops = False
        match = GUARDED_DROP.match(line) if in_drops else None
        if match:
            statement = line.rstrip(b"\n").rstrip(b";").replace(b"'", b"''")
            table = match.group("table").replace(b"'", b"''")
            sink.write(
                b"do $restore$ begin if pg_catalog.to_regclass('" + table + b"') is not null then execute '"
                + statement + b"'; end if; end $restore$;\n"
            )
        else:
            sink.write(line)


STATEMENT_START = re.compile(rb"^(CREATE|ALTER|DROP|COMMENT|TRUNCATE|truncate|do \$restore\$|select cron\.|SELECT pg_catalog\.setval)\b")


def statement_at(source, wanted):
    in_copy = False
    for number, line in enumerate(source, 1):
        if in_copy:
            if line.rstrip(b"\r\n") == b"\\.":
                in_copy = False
            if number == wanted:
                return None
            continue
        if number == wanted:
            return line.rstrip(b"\r\n")[:200].decode("utf-8", "replace") if STATEMENT_START.match(line) else None
        if line.startswith(b"COPY ") and line.rstrip(b"\r\n").endswith(b"FROM stdin;"):
            in_copy = True
    return None


def write_list(path, entries):
    with open(path, "w", encoding="utf-8") as handle:
        for e in entries:
            handle.write(e.line + "\n")


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    p_plan = sub.add_parser("plan")
    p_plan.add_argument("--toc", required=True)
    p_plan.add_argument("--schema-sql", required=True)
    p_plan.add_argument("--target", required=True)
    p_plan.add_argument("--out", required=True)
    p_plan.add_argument("--app-role", default="postgres")
    p_cron = sub.add_parser("cron-sql")
    p_cron.add_argument("--inactive", action="store_true")
    p_cron.add_argument("--app-role", default="postgres")
    sub.add_parser("guard-drops")
    p_at = sub.add_parser("statement-at")
    p_at.add_argument("script")
    p_at.add_argument("line", type=int)
    p_boot = sub.add_parser("bootstrap-list")
    p_boot.add_argument("--toc", required=True)
    p_boot.add_argument("--schema-sql", required=True)
    p_boot.add_argument("--app-role", default="postgres")
    args = parser.parse_args(argv[1:])

    if args.command == "guard-drops":
        guard_drops(sys.stdin.buffer, sys.stdout.buffer)
        sys.stdout.buffer.flush()
        return 0
    if args.command == "statement-at":
        with open(args.script, "rb") as handle:
            found = statement_at(handle, args.line)
        if found:
            print(found)
        return 0
    if args.command == "cron-sql":
        sql, _ = cron_sql(read_cron_jobs(sys.stdin), args.app_role, args.inactive)
        sys.stdout.write(sql)
        return 0

    with open(args.toc, encoding="utf-8") as handle:
        entries = parse_toc(handle.read())
    with open(args.schema_sql, encoding="utf-8") as handle:
        schema_sql = parse_schema_sql(handle.read())

    if args.command == "bootstrap-list":
        for e in bootstrap_list(entries, schema_sql, args.app_role):
            print(e.line)
        return 0

    with open(args.target, encoding="utf-8") as handle:
        tables, sequences, fks = parse_target(handle.read())
    keep, extensions, prelude, summary = plan(entries, schema_sql, tables, sequences, args.app_role, fks)
    os.makedirs(args.out, exist_ok=True)
    write_list(os.path.join(args.out, "restore.list"), keep)
    write_list(os.path.join(args.out, "extensions.list"), extensions)
    with open(os.path.join(args.out, "prelude.sql"), "w", encoding="utf-8") as handle:
        handle.write(prelude)
    summary["cron_jobs"] = any(e.type == "TABLE DATA" and e.schema == "cron" and e.table == "job" for e in entries)
    with open(os.path.join(args.out, "plan.json"), "w", encoding="utf-8") as handle:
        json.dump(summary, handle, indent=1, sort_keys=True)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
