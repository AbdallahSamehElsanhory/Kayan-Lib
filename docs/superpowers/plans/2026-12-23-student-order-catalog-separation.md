# Student Order Catalog Separation Implementation Plan

> **For agentic workers:** Follow this plan task-by-task with TDD. Do not commit; preserve all pre-existing workspace changes.

**Goal:** Separate External Books, Teacher Booklets, and Free Printing in student-order catalogs, UI dependencies, API validation, and persisted order context without changing accounting totals or historical commission records.

**Architecture:** Keep `books` as the shared physical table, add explicit catalog endpoints backed by filtered SQL, and persist each student-order book line’s category and educational context. The backend resolves each category’s registered price and teacher relationship independently; Free Printing continues using its own table and configured price.

**Tech Stack:** Next.js 15/React 19/TypeScript, Node.js ESM, PostgreSQL, Node’s built-in test runner.

**Spec:** User-approved request in this conversation; actual catalog evidence: 19 rows labeled `EXTERNAL` all have a teacher owner and matching `teacher_books` agreement, all lack grade/subject and external orientation prices; 17 student-order lines exist for those records and 16 corresponding commission records were observed.

## Global Constraints

- Keep the existing `books` table; no broad schema redesign.
- External Books must not require, use, or filter by a teacher; use only registered orientation prices.
- Teacher Booklets must follow teacher → grade → booklet, restricted to active booklets and an active matching teacher agreement.
- Free Printing remains in its independent table and price-setting path.
- Never accept client-supplied selling prices; snapshot server-resolved price and item context.
- Do not change unrelated order workflows or historical accounting/commission amounts.
- Preserve all current workspace modifications. Do not commit.
- Never invent missing historical grade metadata; records without a grade remain unavailable to the grade-scoped booklet selector until corrected by an authorized user.

## Review Focus

- Legacy owner-linked records defaulted to `EXTERNAL`: migration may reclassify only when exactly one active or existing `teacher_books` agreement matches `owner_teacher_id`; test a true ownerless external remains external.
- Client category/ID mismatch: test an External ID submitted as a booklet and a booklet ID submitted as external; both must reject before any order/item write.
- Cross-teacher and cross-grade booklet selection: test mismatched teacher and stage/grade independently.
- Tampered client price and unsupported orientation: reject price fields and invalid/missing orientation without persisting an order.
- Mixed category accounting: test total, item snapshots, per-teacher commission ownership, and isolated Free Printing price in one order.

---

### Task 1: Catalog Queries and Safe Classification Migration

**Files:**

- Create: `db/017_student_order_catalog_separation.sql`
- Modify: `src/stage2.js`
- Modify: `src/lib/next-backend.js`
- Test: `test/student-catalog.test.js`

**Interfaces:**

- Produce `listStudentOrderExternalBooks(db, query)` returning only active `EXTERNAL` books with no teacher owner, filtered by optional stage, grade, and subject.
- Produce `listStudentOrderTeacherBooklets(db, teacherId, stage?, grade?)` returning only active `TEACHER_BOOKLET` records joined to that teacher’s active `teacher_books` agreement and active teacher; grade filters are exact.
- Add GET endpoints `/student-order-catalog/external` and `/student-order-catalog/teacher-booklets`.
- Migration adds nullable item snapshot columns `item_type`, `educational_stage`, `grade_year`, and `subject_name`; it reclassifies only records with an unambiguous owner/agreement match, derives grade only from explicit supported title markers, backfills historical item type/context conservatively, and updates the commission trigger to create commissions only for `TEACHER_BOOKLET` lines.

- [ ] Write tests proving external catalog SQL excludes owned/agreement-backed booklets, booklet catalog scopes by teacher/grade and active agreement, and true ownerless externals remain in the external query.
- [ ] Run `node --test test/student-catalog.test.js` and confirm expected failures before implementation.
- [ ] Add the catalog functions/routes and migration, without modifying existing historical amount or commission rows.
- [ ] Rerun the focused test and verify it passes.

### Task 2: Backend Order Classification, Validation, and Persistence

**Files:**

- Modify: `src/stage2.js`
- Modify: `test/student-pricing.test.js`
- Create or modify: `test/student-order-validation.test.js`

**Interfaces:**

- Require `itemType: 'EXTERNAL_BOOK' | 'TEACHER_BOOKLET'` on every `items[]` line.
- External lines require stage, grade, subject, orientation; verify exact match to an active ownerless `EXTERNAL` row; price from the chosen external orientation column; persist `item_type='EXTERNAL_BOOK'`, snapshot context, `teacher_id=NULL`, and zero commission.
- Booklet lines require teacherId, stage, and grade; verify an active teacher, active owned booklet, exact grade/stage, and active matching `teacher_books` agreement; price and commission come from that agreement; persist `item_type='TEACHER_BOOKLET'` and snapshots.
- Reject client-provided price fields with a stable 422 error. Validate quantity before any persistence. Free Printing is unchanged.

- [ ] Add tests for both cross-category swaps, wrong teacher, wrong grade/stage, inactive/missing catalog entries, invalid orientation, and client price tampering.
- [ ] Run the focused test and confirm failures are from the missing validations.
- [ ] Implement validation and snapshots while keeping commission trigger eligibility restricted to booklet lines.
- [ ] Rerun focused tests and verify no writes occur on rejected input.

### Task 3: Dependent Student-Order UI

**Files:**

- Modify: `src/app/student-orders/page.tsx`
- Modify: `src/lib/translations.json`
- Create or modify: `test/student-order-catalog-ui.test.js`

**Interfaces:**

- Fetch external and booklet catalogs from their dedicated endpoints; do not split one general `/books` response into the two categories.
- External section sequence: grade/stage → subject → external title → orientation → quantity.
- Each booklet row sequence: teacher → grade/stage → booklet → quantity. Changing teacher clears grade/booklet and reloads that teacher’s catalog; changing grade clears booklet and fetches exact teacher/stage/grade results.
- Submit explicit `itemType` and context, never price fields. Keep Free Printing in its own form rows and price source.

- [ ] Add regression assertions for independent endpoints, disabled dependent selects, cascading resets, payload item type/context, and isolated free-print calculations.
- [ ] Run the focused UI test and confirm the current shared-catalog behavior fails it.
- [ ] Implement the independent selectors, row state resets, and translations.
- [ ] Rerun focused tests and TypeScript check.

### Task 4: Disposable-Database Direct API Verification

**Files:**

- Create: `scripts/verify-student-order-catalog.mjs`
- Modify: `package.json` only if a convenient test script is needed.

**Interfaces:**

- The verification script creates a uniquely named disposable PostgreSQL database using the configured test/admin connection, applies numbered SQL migrations there, seeds two teachers, two teacher booklets (different teachers/grades), one ownerless external book, and an independent free-print price, then calls the API handler with authenticated `Request` objects. It always drops the disposable DB in `finally` and never writes test orders to `library_system`.
- Direct API assertions cover GET catalog isolation; invalid category swaps, foreign teacher, wrong grade, unsupported orientation, and tampered price rejection; and one successful mixed order with an external item, booklets for both teachers, and free printing. Verify persisted categories/context/prices, total, teacher IDs, commission rows, and free-print item total from PostgreSQL.

- [ ] Write the disposable-database verification harness and run it against the current backend to demonstrate expected failures before the fix (or isolate assertions as they become available).
- [ ] Run it after tasks 1–3 and verify all invalid submissions reject with zero order writes.
- [ ] Verify the mixed order’s persisted rows, exact registered prices, total, commission per teacher, and independent free-print amount.
- [ ] Run `npm run check`, `npm run typecheck`, and `node --test`.
- [ ] Run `npm run migrate` against configured `library_system` only after the disposable verification passes; then run read-only SQL assertions confirming the 19 evidenced legacy records are reclassified without price/history changes and report how many remain without grade metadata.

---
