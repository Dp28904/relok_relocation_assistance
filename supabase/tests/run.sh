#!/usr/bin/env bash
# Applies every migration to a throwaway local Postgres and runs the
# behaviour + security tests. Needs a local PostgreSQL 15+ (psql, initdb, pg_ctl).
#
#   ./supabase/tests/run.sh
#
# Exit code 1 if any check prints FAIL or any statement errors.
set -euo pipefail
cd "$(dirname "$0")/../.."

# Two modes:
#   default           starts a throwaway local Postgres (initdb) and removes it afterwards
#   TEST_PG_HOST set  uses that server instead (CI service container). The role needs
#                     superuser rights; the database relok_test is dropped and recreated.
if [ -n "${TEST_PG_HOST:-}" ]; then
  PSQL=(psql -h "$TEST_PG_HOST" -p "${TEST_PG_PORT:-5432}" -U "${TEST_PG_USER:-postgres}" -q -v ON_ERROR_STOP=1)
  "${PSQL[@]}" -c "DROP DATABASE IF EXISTS relok_test"
else
  PORT=${PGTEST_PORT:-54329}
  WORK=$(mktemp -d)
  trap 'pg_ctl -D "$WORK/data" -m fast stop >/dev/null 2>&1 || true; rm -rf "$WORK"' EXIT

  initdb -D "$WORK/data" -U postgres --auth=trust >/dev/null
  pg_ctl -D "$WORK/data" -o "-p $PORT -c listen_addresses=127.0.0.1 -c unix_socket_directories=''" -l "$WORK/log" -w start >/dev/null
  PSQL=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
fi

"${PSQL[@]}" -c "CREATE DATABASE relok_test"
"${PSQL[@]}" -d relok_test -f supabase/tests/00_supabase_stubs.sql

for f in supabase/migrations/*.sql; do
  "${PSQL[@]}" -d relok_test -f "$f" >/dev/null || { echo "Migration failed: $f"; exit 1; }
  echo "applied $f"
done

status=0
for t in behaviour_test security_test launch_test payments_test profile_test roles_flags_test location_test chat_filter_test relocation_test orders_test order_admin_test featured_test stays_test visits_test agreements_test after_signing_test organizations_test cases_test vendors_test org_billing_test verification_test brokers_test plans_test listing_filter_test id_checks_test; do
  echo "== $t"
  out=$("${PSQL[@]}" -d relok_test -f "supabase/tests/$t.sql" 2>&1 | sed -n 's/.*NOTICE:  //p; /ERROR/p') || status=1 # (set -e would stop here before the error is printed)
  echo "$out"
  if echo "$out" | grep -qE '^FAIL|ERROR'; then status=1; fi
done
exit $status
