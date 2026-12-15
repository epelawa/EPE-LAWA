#!/usr/bin/env bash
# Restore test only (db-restore-drill.yml), NEVER against live.
#
#   scripts/ops/restore_test_bootstrap.sh ARCHIVE SUPERUSER_DSN
#
# A bare supabase/postgres container carries the auth, storage and realtime
# tables at the image's starting version. In a real project, Supabase's Auth,
# Storage and Realtime services upgrade those tables themselves when they start,
# so a real restore always lands on tables shaped like the backup's. This makes
# the throwaway database match that: it rebuilds Supabase's own tables in those
# three schemas from the archive's definitions (no rows, Supabase's owners), then
# gives `postgres` the access it has on a real project. The app itself is then
# restored by scripts/ops/restore_db.sh as `postgres`, exactly like a live restore.
set -euo pipefail

if [ "$#" -ne 2 ]; then
  echo "usage: $0 ARCHIVE SUPERUSER_DSN" >&2
  exit 2
fi
ARCHIVE="$1"
DSN="$2"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

PSQL=(psql "$DSN" -X -q -v ON_ERROR_STOP=1)
if [ "$("${PSQL[@]}" -Atc "select rolsuper from pg_roles where rolname = current_user")" != "t" ]; then
  echo "The restore test bootstrap needs the container's superuser." >&2
  exit 1
fi
case "$DSN" in *127.0.0.1* | *localhost* | *host=/*) ;; *) echo "Refusing: the bootstrap only runs against a local throwaway database." >&2; exit 1 ;; esac

pg_restore --list "$ARCHIVE" > "$WORK/toc.txt"
pg_restore --schema-only --file=- "$ARCHIVE" > "$WORK/schema.sql"
python3 "$HERE/restore_plan.py" bootstrap-list --toc "$WORK/toc.txt" --schema-sql "$WORK/schema.sql" > "$WORK/bootstrap.list"

"${PSQL[@]}" <<'SQL'
set client_min_messages = warning;
drop schema if exists auth cascade;
drop schema if exists storage cascade;
drop schema if exists realtime cascade;
create schema auth authorization supabase_admin;
create schema storage authorization supabase_admin;
create schema realtime authorization supabase_admin;
grant all on schema auth to supabase_auth_admin;
grant all on schema storage to supabase_storage_admin;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'supabase_realtime_admin') then
    execute 'grant all on schema realtime to supabase_realtime_admin';
  end if;
end $$;
SQL
# Owner roles a real project's services create themselves (supabase_realtime_admin
# comes with Realtime, which a bare container does not run).
awk '{print $NF}' "$WORK/bootstrap.list" | grep -E '^[a-z_][a-z0-9_]*$' | sort -u | while read -r role; do
  "${PSQL[@]}" -v role="$role" <<'SQL'
select format('create role %I nologin noinherit', :'role') where not exists (select 1 from pg_roles where rolname = :'role') \gexec
SQL
done
# With owners (no --no-owner), so tables belong to Supabase's roles as on live.
pg_restore --schema-only --no-privileges --single-transaction --exit-on-error \
  --use-list="$WORK/bootstrap.list" --dbname "$DSN" "$ARCHIVE"
"${PSQL[@]}" <<'SQL'
grant usage on schema auth, storage, realtime to postgres, anon, authenticated, service_role;
grant all on all tables in schema auth, storage, realtime to postgres, service_role;
grant all on all sequences in schema auth, storage, realtime to postgres, service_role;
grant execute on all functions in schema auth, storage, realtime to postgres, anon, authenticated, service_role;
SQL
echo "Supabase's auth, storage and realtime tables now match the backup (no rows)."
