#!/bin/bash
# Runs supabase/setup.sql (twice, and over the copy on main) on a throwaway local Postgres with a stand-in for
# Supabase's auth schema, then the permission checks in tests/sql/. Never touches the live project.
#   bash tests/check_sql.sh        (needs Postgres 15+ installed: initdb, pg_ctl, psql)
set -euo pipefail
cd "$(dirname "$0")/.."
BIN=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1); [ -n "$BIN" ] || BIN=$(dirname "$(command -v initdb)")
D=$(mktemp -d /var/tmp/ocsql.XXXX); trap 'su_run "$BIN/pg_ctl -D $D/data stop -m immediate" >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
su_run(){ if [ "$(id -u)" = 0 ]; then su postgres -c "$1"; else bash -c "$1"; fi; }
[ "$(id -u)" = 0 ] && chown postgres "$D"
su_run "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-k $D -p 5599 -c listen_addresses=' -l $D/log start >/dev/null"
P="psql -h $D -p 5599 -U postgres -q -v ON_ERROR_STOP=1 -X"
cat > "$D/stub.sql" <<'SQL'
do $$ begin create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; exception when duplicate_object then null; end $$;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
grant usage on schema auth to anon, authenticated; grant usage on schema public to anon, authenticated;
SQL
run(){ local db=$1; shift; if ! $P -d "$db" -tA "$@" > "$D/out" 2>&1; then grep -v NOTICE "$D/out"; echo "FAILED in $db: $*"; exit 1; fi; grep -v -e NOTICE -e "^$" "$D/out" || true; }
for db in fresh upgrade; do $P -c "create database $db"; run $db -f "$D/stub.sql"; done
run fresh -f supabase/setup.sql -f supabase/setup.sql                       # a new project, and running it again
if git show main:supabase/setup.sql > "$D/old.sql" 2>/dev/null; then run upgrade -f "$D/old.sql"; fi
run upgrade -f supabase/setup.sql                                           # over what the live project has now
for db in fresh upgrade; do for t in tests/sql/*.sql; do echo -n "$db: "; run $db -f "$t"; done; done
