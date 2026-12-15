#!/usr/bin/env bash
# Restore a db-backup.yml archive into a Supabase database as its `postgres` role.
#
#   scripts/ops/restore_db.sh ARCHIVE DSN [--test]
#
# The ONE restore path: db-restore.yml (live) and db-restore-drill.yml (the
# weekly restore test, into a throwaway database) both call this script, so the
# test proves exactly what an emergency restore would run.
#
# A backup is a full pg_dump, so it also holds objects Supabase owns (event
# triggers, auth/storage/realtime/cron internals, extensions) that `postgres` may
# not drop. scripts/ops/restore_plan.py keeps only what belongs to the app; see
# its header for the rules. Everything replays in ONE transaction with
# ON_ERROR_STOP, so a failed restore changes nothing.
#
# --test  restore test only: scheduled jobs come back paused, so the throwaway
#         database never runs them (they call the live site).
#
# Output: progress lines and, on failure, only the error lines (never DETAIL or
# CONTEXT, which can quote row data; the repository's run logs are public).
# Writes $RESTORE_WORKDIR/plan.json and $RESTORE_WORKDIR/first_error.txt when
# RESTORE_WORKDIR is set (otherwise a temporary directory is used).
set -euo pipefail

if [ "$#" -lt 2 ]; then
  echo "usage: $0 ARCHIVE DSN [--test]" >&2
  exit 2
fi
ARCHIVE="$1"
DSN="$2"
MODE="${3:-}"
case "$MODE" in "" | --test) ;; *) echo "unknown option: $MODE" >&2; exit 2 ;; esac
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WORK="${RESTORE_WORKDIR:-$(mktemp -d)}"
mkdir -p "$WORK"
test -s "$ARCHIVE"

PSQL=(psql "$DSN" -X -q -v ON_ERROR_STOP=1)

# 1. What the archive holds, and the SQL of its schema (no rows) for classifying triggers.
pg_restore --list "$ARCHIVE" > "$WORK/toc.txt"
pg_restore --schema-only --file=- "$ARCHIVE" > "$WORK/schema.sql"

# 2. Which Supabase tables and sequences this role may refill in the target, and
#    the foreign keys between them (they stay in force while rows load).
"${PSQL[@]}" -At -F $'\t' > "$WORK/target.tsv" <<'SQL'
select 'table', n.nspname || '.' || c.relname
from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname in ('auth', 'storage') and c.relkind in ('r', 'p')
  and case when c.relkind in ('r', 'p') then has_table_privilege(c.oid, 'INSERT') and has_table_privilege(c.oid, 'TRUNCATE') else false end
union all
select 'sequence', n.nspname || '.' || c.relname
from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname in ('auth', 'storage') and c.relkind = 'S'
  and case when c.relkind = 'S' then has_sequence_privilege(c.oid, 'UPDATE') else false end
union all
-- Foreign keys between them: their rows must load parents first.
select 'fk', con.conrelid::regclass::text || '>' || con.confrelid::regclass::text
from pg_catalog.pg_constraint con
where con.contype = 'f' and con.conrelid <> con.confrelid
  and con.conrelid::regclass::text ~ '^(auth|storage)\.' and con.confrelid::regclass::text ~ '^(auth|storage)\.';
SQL

# 3. The plan.
python3 "$HERE/restore_plan.py" plan --toc "$WORK/toc.txt" --schema-sql "$WORK/schema.sql" \
  --target "$WORK/target.tsv" --out "$WORK"
CRON_FLAGS=()
[ "$MODE" = "--test" ] && CRON_FLAGS=(--inactive)
: > "$WORK/cron.sql"
if python3 -c 'import json,sys; sys.exit(0 if json.load(open(sys.argv[1]))["cron_jobs"] else 1)' "$WORK/plan.json"; then
  pg_restore --data-only --schema=cron --table=job --file=- "$ARCHIVE" \
    | python3 "$HERE/restore_plan.py" cron-sql "${CRON_FLAGS[@]}" > "$WORK/cron.sql"
fi
python3 - "$WORK/plan.json" <<'PY'
import json, sys
p = json.load(open(sys.argv[1]))
print(f"Plan: {p['kept_entries']} entries from the app schemas {', '.join(p['app_schemas'])}; "
      f"{len(p['data_tables'])} tables of rows ({len(p['emptied_platform_tables'])} Supabase account/file tables refilled); "
      f"{len(p['skipped'])} Supabase-owned entries left alone.")
PY

# 4. One transaction: extensions (created if missing, never dropped), prelude
#    (publications, empty the refilled Supabase tables), the app with --clean,
#    then the scheduled jobs.
set +e
{
  pg_restore --no-owner --no-privileges --use-list="$WORK/extensions.list" --file=- "$ARCHIVE"
  cat "$WORK/prelude.sql"
  pg_restore --clean --if-exists --no-owner --no-privileges --use-list="$WORK/restore.list" --file=- "$ARCHIVE" \
    | python3 "$HERE/restore_plan.py" guard-drops
  cat "$WORK/cron.sql"
} | tee "$WORK/restore.sql" | "${PSQL[@]}" --single-transaction -f - 2> "$WORK/psql.err" > /dev/null
STATUS=("${PIPESTATUS[@]}")
set -e
if [ "${STATUS[0]}" != 0 ] || [ "${STATUS[1]}" != 0 ] || [ "${STATUS[2]}" != 0 ]; then
  # Error lines only: DETAIL/CONTEXT/LINE can quote row data.
  grep -E '(ERROR|FATAL|error):' "$WORK/psql.err" | sed -E 's/^psql:<stdin>:/line /' | cut -c1-300 | head -n 20 > "$WORK/errors.txt" || true
  # The failing statement too, but only a schema statement (never a row of data).
  LINE=$(grep -m1 -oE '^psql:<stdin>:[0-9]+:' "$WORK/psql.err" | grep -oE '[0-9]+' || true)
  if [ -n "$LINE" ]; then
    STATEMENT=$(python3 "$HERE/restore_plan.py" statement-at "$WORK/restore.sql" "$LINE" | tr -cd '[:print:]' || true)
    [ -n "$STATEMENT" ] && echo "statement: $STATEMENT" >> "$WORK/errors.txt"
  fi
  head -n 1 "$WORK/errors.txt" | tr -cd '[:print:]' > "$WORK/first_error.txt"
  [ -s "$WORK/first_error.txt" ] || echo "the restore stopped (status ${STATUS[*]})" > "$WORK/first_error.txt"
  echo "Restore failed and was rolled back; nothing changed. Errors:" >&2
  cat "$WORK/errors.txt" >&2
  exit 1
fi
rm -f "$WORK/restore.sql" "$WORK/psql.err"
echo "Restore finished in one transaction."
