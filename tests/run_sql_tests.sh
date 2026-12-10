#!/usr/bin/env bash
# Bazaviy testlar: toza bazaga mock + 01..16 SQL fayllar, keyin huquqlar testi.
# Ishlatish: PGHOST=... PGPORT=... PGUSER=postgres bash tests/run_sql_tests.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DB=${TEST_DB:-davomat_test}
P="psql -v ON_ERROR_STOP=1 -q -X"
$P -d postgres -c "drop database if exists $DB with (force)" -c "create database $DB"
$P -d $DB -f tests/mock_supabase.sql
for f in supabase/[0-9][0-9]_*.sql; do
  case "$(basename "$f")" in 03_*) continue;; esac     # 03 — xodimlar ro'yxati, repoda yo'q
  echo "→ $f"
  # pg_net va pg_cron mock bilan almashtirilgan; pgcrypto haqiqiy kengaytma
  sed -e '/create extension if not exists pg_net/d' -e '/create extension if not exists pg_cron/d' "$f" | $P -d $DB -o /dev/null 2>&1 | { grep -v NOTICE || true; }
done
echo "→ qayta ishga tushirish (idempotentlik)"
for f in supabase/[12][0-9]_*.sql; do sed -e '/create extension if not exists pg_/d' "$f" | $P -d $DB -o /dev/null 2>&1 | { grep -v NOTICE || true; }; done
echo "→ huquqlar testi"
$P -d $DB -t -o /dev/null -f tests/rls_test.sql 2>&1 | sed -n -e "s/.*NOTICE:  ok: /  ✓ /p" -e "/ERROR/p"
echo "✅ SQL testlar o'tdi"
