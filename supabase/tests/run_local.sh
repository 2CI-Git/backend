#!/usr/bin/env bash
# Replays every migration on a throwaway local Postgres and runs the checks.
# Usage: PGHOST=... PGPORT=... ./supabase/tests/run_local.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
db=twoci_migration_test
psql -q -U postgres -c "drop database if exists $db" -c "create database $db"
run() { psql -q -v ON_ERROR_STOP=1 -v dir="$here" -U postgres -d "$db" -f "$1"; }
run "$here/supabase_stub.sql"
run "$here/../migrations/0001_initial_schema.sql"
run "$here/../migrations/0002_rls_hardening.sql"
run "$here/live_state_before_0003.sql"
for m in "$here"/../migrations/0[0-9][0-9][0-9]_*.sql; do
  case "$(basename "$m")" in 0001_*|0002_*) continue;; esac
  echo "applying $(basename "$m")"; run "$m"
done
for t in "$here"/0*_checks.sql; do echo "checking $(basename "$t")"; run "$t"; done
echo "all checks passed"
