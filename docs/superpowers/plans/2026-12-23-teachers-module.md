# Teachers Module Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete the teacher lifecycle, booklet catalog, five teacher detail pages, auditable account/debt and commission views, orders, reports, PDF invoices, and owner-chat Telegram delivery without duplicating financial records.

**Architecture:** Extend the existing Next.js/Node ESM/PostgreSQL services and report infrastructure. Keep teacher-order debt authoritative in teacher-order items and unreversed allocations; render that debt in the teacher ledger as derived events rather than posting a second debt balance. Keep teacher commissions authoritative in commission/reversal rows and cash transfers authoritative in account transactions.

**Tech Stack:** Next.js 15, React 19, TypeScript, Node.js ESM, PostgreSQL, Node built-in test runner, PDFKit, existing Telegram bot integration.

**Spec:** User-provided “Kayan Library – Complete Teachers Module Implementation Specification” and `docs/DECISIONS.md`.

## Global Constraints

- Preserve the existing nonnegative cash, no-overpayment, immutable-ledger, immutable-log, allocation, cancellation, and recovery safeguards.
- Never create an additional debt record where the order and allocation views already represent the same debt.
- Never post a teacher-order payment to teacher cash balance; it is a separate payment/allocation, with `balance_effect = 0`.
- Keep role restrictions and teacher ownership checks on every API path.
- Use existing settings for library contact, Telegram credentials, library branding, and ARC Agency footer asset.
- Do not hard-delete a teacher or booklet when related accounting, orders, commissions, users, or audit history make deletion unsafe; preserve reversible deactivation.
- Do not commit changes.

## Review Focus

- Retried order creation must not create another order/debt/notification; existing idempotency remains the write boundary.
- Reversing allocations/cancelling orders must not make ledger debt or paid totals double-count.
- Credited commissions after reversals must report their net remaining value, not gross historical value.
- Inactive teachers/booklets and grades outside a stage must not be selectable for new orders.
- Telegram failure must not roll back financial transactions; notification state and retry behavior remain visible and auditable.

---

### Task 1: Teacher lifecycle and booklet catalog safety

**Files:** `src/services.js`, `src/lib/next-backend.js`, `src/app/teachers/page.tsx`, `db/016_teacher_module_reporting.sql`, `test/teacher-module.test.js`.

**Interfaces:** Add a teacher deletion service/API that refuses deletion when business/accounting/audit dependencies exist; retain existing deactivate/reactivate operations. Add teacher booklet deletion behavior only where existing constraints permit it, otherwise use the current archive operation. Keep booklet price resolution in the current `resolveBookPricing` path and stage/grade checks.

- [ ] Write failing tests for deletion refusal when teacher history exists and grade/stage rules.
- [ ] Run the focused tests and confirm expected failures.
- [ ] Implement safe delete guards and retain archive/reactivate behavior.
- [ ] Verify owner/staff permissions and return clear conflict codes.
- [ ] Run focused tests.

### Task 2: Complete account ledger and commission rollups

**Files:** `src/stage2.js`, `src/services.js`, `src/lib/next-backend.js`, `src/app/teachers/page.tsx`, `db/016_teacher_module_reporting.sql`, `test/teacher-module.test.js`.

**Interfaces:** Add `listTeacherAccountLedger(db, teacherId, query, user)` returning normalized events from account transactions, teacher orders, teacher-order payments, and allocation reversals. Add per-book commission summary using `v_commissions` net rows. Correct `v_teacher_summary.credited_commission` to aggregate net commission after reversals.

- [ ] Test ledger source categories and no duplicate representation of order debt/payments.
- [ ] Test per-book earned/transferred/pending commission and net after reversal.
- [ ] Implement the read models and migration view correction.
- [ ] Wire account and commission pages to the read models and date filters.
- [ ] Run focused tests.

### Task 3: Teacher-order workflows and reporting delivery

**Files:** `src/services.js`, `src/lib/next-backend.js`, `src/lib/pdf-report.js`, `src/teacher-reports.js`, `src/telegram.js`, `src/app/teachers/page.tsx`, `src/app/teacher-orders/page.tsx`, `docs/openapi.yaml`, `test/teacher-module.test.js`.

**Interfaces:** Reuse `createTeacherOrder`, payment allocation, delivery/cancellation, order PDF, and owner Telegram send. Add contextual teacher-order entry and complete unpaid report details; ensure report DTOs include generated-at, period, contact, order/item totals, and required caption.

- [ ] Test report period/generation metadata and exact Telegram caption.
- [ ] Test unpaid totals and multi-item order detail rows.
- [ ] Implement/report only with existing accounting records; preserve notification failure state and retry protection.
- [ ] Verify PDF output is a valid PDF buffer and includes shared brand/footer/contact sources.
- [ ] Run focused tests.

### Task 4: Five-page teacher detail navigation and reports UI

**Files:** `src/app/teachers/page.tsx`, `src/app/teacher-orders/page.tsx`, `src/lib/translations.json`, `src/lib/next-backend.js`.

**Interfaces:** Replace detail tabs with a secondary navigation containing exactly Teacher Booklets, Teacher Accounts, Teacher Orders, Teacher Commissions, and Teacher Reports. New order form remains bound to selected teacher, lists only that teacher’s active booklets after grade selection, supports multiple grades/items, and calls the existing order API.

- [ ] Add failing UI/domain tests for order catalog filtering by teacher and grade and two independent fulfillment/payment statuses.
- [ ] Implement five-page secondary navigation and per-page controls/actions.
- [ ] Provide bilingual labels and status descriptions.
- [ ] Run typecheck and focused tests.

### Task 5: Verification and completion report

**Files:** `package.json`, documentation as needed, all changed files.

- [ ] Run `npm run check`.
- [ ] Run `npm run typecheck`.
- [ ] Run `npm run build`.
- [ ] Run all available `node --test` tests and database integration tests only against a disposable test database.
- [ ] Review the diff for preserved pre-existing edits, unintended files, migration ordering, and exact spec coverage.
- [ ] Report features, files, migrations, tests, and unverified/live-environment limitations; do not commit.
