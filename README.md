# Library & Teacher Accounting System (مكتبة كيان)

Arabic & English bilingual (RTL / LTR) web application for managing library teachers, books, teacher orders & debts, teacher payments & allocations, separate cash accounts, student orders (unified payment & delivery), book-level pending/credited teacher commissions, cancellations/refunds, reports with CSV export, audit logs, staff accounts, and encrypted Telegram account summaries.

## Technology Stack

- **Frontend:** Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4 (Premium Bento light design), Framer Motion, Font Awesome 6, Google Fonts (**Baloo Bhaijaan 2** for Arabic, **National Park** for English)
- **Backend:** Next.js App Router Route Handlers with server-side domain services and `pg` (PostgreSQL driver). All `/api/v1/*` operations run directly inside Next.js.
- **Database:** PostgreSQL 14+ (tested on PostgreSQL 18)
- **Localization:** Centralized dictionary (`src/lib/translations.json`) + Excel synchronization workflow (`ARC_Library_System_Arabic_Language_Dictionary.xlsx`)
- **Testing:** Node.js built-in test runner (`node --test`)

## Quick Start

### 1. Install dependencies

```bash
npm ci
```

### 2. Configure environment

Copy `.env.example` to `.env` in the project root and set real values:

- `DATABASE_URL` — PostgreSQL connection string
- `SESSION_SECRET` — 32+ random characters (e.g. `openssl rand -hex 32`)
- `SETTINGS_ENCRYPTION_KEY` — 64 hex characters (32 bytes) for encrypting Telegram bot tokens at rest
- `PORT` — Next.js HTTP port (default `3000`)

### 3. Run database migrations

One single idempotent command handles both fresh databases and upgrading existing ones:

```bash
npm run migrate
```

Migration order: `001_baseline.sql` → `002_safeguards.sql` → `003_commission.sql` → `004_stage2.sql` → `005_cancellations.sql` → `006_recovery.sql` → `007_complete.sql` → `008_business_refactor.sql` → `009_refinement.sql` → `010_kayan_frontend_workflows.sql` → `011_multi_teacher_free_print.sql` → `012_student_multi_teacher_free_print.sql` → `013_teacher_order_fulfillment_notifications.sql` → `014_student_order_teacher_backfill_repair.sql` → `015_student_independent_pricing.sql` → `016_teacher_module_reporting.sql` → `017_student_order_catalog_separation.sql` → `018_teacher_order_delivery_safeguard.sql`.

Use the numbered migrations for both fresh and existing databases so the migration ledger remains consistent; do not substitute the older `Full Schematic.sql` for the latest migrations.

### 4. Create the initial Owner account

```bash
OWNER_USERNAME=owner OWNER_PASSWORD='choose-a-strong-10-plus-char-password' npm run create-owner
```

### 5. (Optional) Load fictional demo seed data

Development/testing only — refuses to run when `NODE_ENV=production`:

```bash
npm run seed
```

### 6. Build and start the application

Development mode:

```bash
npm run dev
```

Production mode:

```bash
npm run build
npm start
```

Open `http://localhost:3000` in your browser.

## Excel Localization Workflow

All UI text (Arabic and English) is stored in `src/lib/translations.json` and mirrored to `ARC_Library_System_Arabic_Language_Dictionary.xlsx`:

- **Export current dictionary to Excel:** `npm run i18n:export`
- **Edit Arabic/English wording** in `ARC_Library_System_Arabic_Language_Dictionary.xlsx` (do not change `Translation Key` or `Editable = NO` rows).
- **Sync Excel edits back to the app:** `npm run i18n:sync` (validates missing values, duplicate keys, and missing English translations before updating `src/lib/translations.json`).

## Logo Assets

- Kayan logo and app icons: `public/assets/brand/`
- ARC Agency footer logo: `public/images/arc-agency-logo.png`

## Automated Tests

Run the Node.js built-in test suite:

```bash
node --test
```

## Documentation

- Arabic quick guide: `README.ar.md`
- Decisions & assumptions: `docs/DECISIONS.md`
- Deployment, backup & restore: `docs/DEPLOYMENT.md`
- Telegram setup guide: `docs/TELEGRAM_SETUP.md`
- OpenAPI specification: `docs/openapi.yaml`
- Current verification status: `PROJECT_STATUS.md`
