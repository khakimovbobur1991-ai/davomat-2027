# UI testlar
Mahalliy Postgres (01–17 SQL qo'llangan) + soxta Supabase serveri + Playwright.
1. `PGHOST=/tmp/pg PGPORT=5544 PGDATABASE=t1` — tayyor baza (tests/mock_supabase.sql, so'ng supabase/*.sql, tests/rls_test.sql dagi test foydalanuvchilar).
2. `node tests/ui/server.js &` (8099-port)
3. `PLAYWRIGHT_PATH=/yo/l/playwright node tests/ui/smoke.js`
Login uchun: admin, usta1, usta2, su, bb, bn, tb (parol test12345).
