# Project Status — Library & Teacher Accounting System (مكتبة كيان)

## Verified & Passing (PostgreSQL 18 + Node.js 26)
- **Migrations (`001`–`008`):** Applied cleanly on fresh databases; 2nd-pass idempotency verified (`SKIP` for all 8 migrations).
- **Consolidated Schema (`Full Schematic.sql`):** Applied cleanly on a fresh PostgreSQL 18 database.
- **Database Safeguards (`db/test.sql`):** 4/4 SQL checks passed (order debt, cash balance, allocation/overdraft guards, immutability triggers).
- **Seed Script (`scripts/seed.js`):** Verified on a fresh migrated database.
- **Syntax Checks (`npm run check`):** Passed on all backend, script, and frontend ES modules.
- **Automated Test Suites (6/6 passing against isolated PostgreSQL 18 databases):**
  1. `test/api.test.js` — Teacher orders, payments, allocations, concurrency, pending commissions.
  2. `test/stage2.test.js` — Student orders, payments, deliveries, cash account deposits/withdrawals, commission credits.
  3. `test/stage3.test.js` — Cancellations, refunds, commission reversals, recovery tracking & settlements.
  4. `test/telegram.test.js` — Owner-only settings, AES-256-GCM token encryption & masking, preview, send, error handling.
  5. `test/complete.test.js` — Custom dates, allocation reversals, cash reversals, bulk commission credits, reports, CSV export with formula-injection protection, staff RBAC, logout session revocation.
  6. `test/refactor.test.js` — Book ownership (`owner_teacher_id`), `NO_TEACHERS_EXIST`, duplicate `bookCode`, commission calculation & adjustment, fixed pricing on orders, `TEACHER` role RBAC isolation, all 5 payment methods (`CASH`, `VODAFONE_CASH`, `INSTA_PAY`, `FAWRY`, `OTHER`), unified atomic `تم الاستلام` (`receive`), `CONFIRMED` undistributed commissions, and teacher-safe Telegram reports (`INVENTORY` & `FINANCIAL`) with zero internal leaks.

## Implemented Business Rules & UI
- Arabic RTL Premium Bento UI (`public/index.html`, `public/css/app.css`, `public/js/*.js`) with Alexandria font and zero emojis.
- Role-based access control: `OWNER`, `STAFF`, and `TEACHER` (teachers only see and order their own books and view their own balances).
- Logo placeholder at `public/images/library-logo.png` with safe SVG fallback.
- `npm run dev` (`node --env-file-if-exists=.env --watch-path=src src/server.js`) and `npm start`.

## Operational Notes for Local `library_system` Database
- If tables in `library_system` were created by `postgres` while `.env` connects as `library_app`, run the `ALTER TABLE ... OWNER TO library_app;` / `GRANT` statements as `postgres` so migration `008_business_refactor.sql` can alter `books` and `users`.
- Live browser UI clicking and real Telegram Bot API delivery depend on running `npm run dev` against the migrated `library_system` database with a real bot token.
