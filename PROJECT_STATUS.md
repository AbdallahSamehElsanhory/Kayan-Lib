# Project Status — Library & Teacher Accounting System (مكتبة كيان)

## Verified & Passing (PostgreSQL 18 + Node.js 26)
- **Migrations (`001`–`009`):** Applied cleanly on fresh databases; 2nd-pass idempotency verified (`SKIP` for all 9 migrations).
- **Consolidated Schema (`Full Schematic.sql`):** Applied cleanly on a fresh PostgreSQL 18 database.
- **Database Safeguards (`db/test.sql`):** 4/4 SQL checks passed.
- **Seed Script (`scripts/seed.js`):** Verified on a fresh migrated database.
- **Syntax Checks (`npm run check`):** Passed on all backend, script, and frontend ES modules (including `public/js/i18n.js`).
- **TypeScript & Next.js Build (`npm run typecheck`, `npm run build`):** Passed cleanly across all 15 Next.js App Router routes and `/api/v1/[...path]` runtime proxy.
- **Automated Test Suites (8/8 passing against isolated PostgreSQL 18 databases):**
  1. `test/api.test.js`
  2. `test/stage2.test.js`
  3. `test/stage3.test.js`
  4. `test/telegram.test.js`
  5. `test/complete.test.js`
  6. `test/refactor.test.js`
  7. `test/refinement.test.js` — Removed book metadata (`book_code`, `author`, `publisher`, `edition`, `isbn`), book edit pricing preserving historical orders, teacher debt settlement from available cash balance (`POST /teachers/:id/settle-debt`), and Arabic/English `i18n` dictionary parity.
  8. `test/commissions-agg.test.js` — Book-level commission aggregation, details reconciliation, and atomic full book commission distribution.

## Implemented Business Rules & UI
- **Next.js 15 + React 19 + TypeScript + Tailwind CSS v4** frontend with **Premium Bento** light design, **Baloo Bhaijaan 2** (Arabic RTL) and **National Park** (English LTR) Google Fonts, Font Awesome 6 icons, Framer Motion transitions, and zero emojis.
- **Centralized i18n & Excel Dictionary:** `src/lib/translations.json` (263 keys) synchronized with `ARC_Library_System_Arabic_Language_Dictionary.xlsx` via `npm run i18n:export` and `npm run i18n:sync`.
- **Role-based access control:** `OWNER`, `STAFF`, and `TEACHER` (teachers only see and order their own books and view their own balances).
- **Unified Runner:** `npm run dev` and `npm start` (`scripts/run-app.mjs`) launch both the Node.js API backend (`API_PORT=3001`) and Next.js (`PORT=3000`).

## Operational Notes for Local `library_system` Database
- If tables in `library_system` were created by `postgres` while `.env` connects as `library_app`, run the `ALTER TABLE ... OWNER TO library_app;` / `GRANT` statements as `postgres` so migration `008_business_refactor.sql` can alter `books` and `users`.
- Live browser UI clicking and real Telegram Bot API delivery depend on running `npm run dev` against the migrated `library_system` database with a real bot token.
