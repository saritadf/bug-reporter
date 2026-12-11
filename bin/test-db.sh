#!/usr/bin/env bash
# Starts a throwaway local Postgres that mimics Supabase (roles + extensions schema) and applies the
# migration. Usage: bin/test-db.sh   then   PGHOST=/tmp PGPORT=54329 npm test (in service/).
set -euo pipefail
BIN="${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin | tail -1)}"
DATA="${PGDATA_DIR:-/tmp/bug-reporter-pg}"
PORT="${PGPORT:-54329}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RUN_AS=()
if [ "$(id -u)" = "0" ]; then id -u postgres >/dev/null 2>&1 || useradd -m postgres; RUN_AS=(su postgres -c); fi
run() { if [ ${#RUN_AS[@]} -gt 0 ]; then "${RUN_AS[@]}" "$*"; else bash -c "$*"; fi; }

if [ ! -f "$DATA/PG_VERSION" ]; then
  mkdir -p "$DATA"; [ ${#RUN_AS[@]} -gt 0 ] && chown postgres "$DATA"
  run "$BIN/initdb -D $DATA -A trust -U postgres >/dev/null"
fi
run "$BIN/pg_ctl -D $DATA -o '-p $PORT -k /tmp' -l $DATA.log status >/dev/null || $BIN/pg_ctl -D $DATA -o '-p $PORT -k /tmp' -l $DATA.log start >/dev/null"
sleep 1
export PGOPTIONS="-c client_min_messages=warning"
PSQL=(psql -h /tmp -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q)
"${PSQL[@]}" <<'SQL'
do $$ begin
  if not exists (select from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema if not exists extensions;
create extension if not exists pgcrypto schema extensions;
SQL
for migration in "$ROOT"/supabase/migrations/*.sql; do "${PSQL[@]}" -f "$migration"; done
"${PSQL[@]}" -f "$ROOT/supabase/tests/bug_reporter_test.sql"
