#!/usr/bin/env bash
# Applies the migrations to an empty local database and runs the access tests.
# Uses the standard PG* variables. Needs PostgreSQL with pgTAP. Do not point it at a Supabase project.
set -euo pipefail
cd "$(dirname "$0")/.."
# Supabase puts extensions on the search path, so match that here.
export PGOPTIONS="-c search_path=public,extensions"
run() { psql -X -q -v ON_ERROR_STOP=1 "$@"; }
run -f tests/local_auth_stub.sql
for migration in migrations/*.sql; do run -f "$migration"; done
output=$(run -At -f tests/private_data.sql)
echo "$output"
if grep -qE '^not ok|^# Looks like' <<< "$output"; then exit 1; fi
