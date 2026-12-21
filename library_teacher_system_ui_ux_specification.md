# UI/UX Specification — Library & Teacher Accounting System
**Version:** 1.0  
**Purpose:** Screen map and detailed interface behavior for implementation.

## 1. Product goals and scope
This is an internal system used by the library owner or staff. Teachers and students do not log in. The interface manages teachers, books, teacher orders and debts, payments and allocations, separate teacher account balances, student orders/payments/delivery, teacher commissions, reports, and audit history.

### UX principles
- Keep teacher-order debt, teacher account balance, student receivables, and pending commissions separate.
- Preview financial effects before posting.
- Never rely on color alone to communicate status.
- Preserve posted financial history; corrections use reversals or compensating records.
- Provide fast search and shortcuts from related screens.
- Show clear loading, empty, success, validation, and server-error states.
- Use EGP consistently and format amounts clearly (e.g. `1,500 EGP`).
- Desktop-first, responsive for tablet/mobile.

## 2. Application shell and navigation
### Main layout
- Sidebar: Dashboard, Teachers, Books, Teacher Orders, Teacher Payments, Teacher Accounts, Student Orders, Teacher Commissions, Reports, Operation History, Settings (only approved settings).
- Top bar: page title/breadcrumb, global search, current staff identity if authentication exists.
- Main content: tables, forms, summary cards, detail sections.
- Dialogs: confirmation/review for financial actions.
- Toasts: successful lightweight actions; inline/persistent panels for important errors.

### Global search
Search teachers by name/contact, books by title/code, orders by reference/teacher/student, and transactions by reference. Results display record type, name/reference, date, and status; clicking opens details.

### Global states
- Loading: skeleton/loader; prevent duplicate submit.
- Empty: explanatory message and relevant create action.
- Success: record reference and link to details.
- Validation: field-level message plus form summary.
- Server error: explain that save could not be confirmed; for financial actions, advise checking the record before retrying.
- Unsaved changes: warn before leaving.
- Permission error: show clear message if roles are implemented.

## 3. Financial display rules
### Teacher detail summary — separate cards
1. **Outstanding teacher-order debt** — remaining debt after valid allocations.
2. **Unallocated teacher payments** — money received but not assigned to orders.
3. **Teacher account balance** — separate account credits/debits.
4. **Pending teacher commissions** — eligible but not transferred.
5. **Commission transferred** — historical amount already credited.

Never label these simply “Balance,” and never automatically net account balance against order debt.

### Order row
Order reference/date, teacher, total, allocated/paid amount, remaining debt, status.

Example: Total 800 EGP; allocated 700 EGP; **remaining debt 100 EGP**.

### Payment row
Reference/date, teacher, received amount, allocated amount, **unallocated amount**, allocation status.

### Student order
Show total, paid, remaining receivable, ordered quantity, delivered quantity/status, and commission status separately.

### Status styling
Use text labels and visual indicators: green for completed/paid, amber for pending/partial/unallocated, red for blocked/overdue, gray for draft/inactive/cancelled. Color is supplementary only.

## 4. Screen map
- Dashboard
- Teachers → List → Add/Edit → Details (Overview, Orders, Payments & Allocations, Account Transactions, Commissions, History)
- Books → List → Add/Edit → Details
- Teacher Orders → List → Create → Details
- Teacher Payments → List → Record → Details/Allocate
- Teacher Accounts → Activity → Deposit / Withdrawal → Transaction Details
- Student Orders → List → Create → Details (Payments, Delivery, Commissions)
- Teacher Commissions → Overview → Details → Transfer
- Reports
- Operation History
- Settings (limited to approved settings)

---

# 5. Detailed screen specifications

## Screen 1 — Dashboard
**Access:** Application launch / main navigation.

**Components**
- Summary cards: outstanding teacher-order debt, unallocated teacher payments, teacher account balances, pending teacher commissions, outstanding student receivables, student orders awaiting delivery (if delivery tracking exists).
- Recent activity: teacher orders, payments, account transactions, student orders, commission transfers.
- Quick actions: Add Teacher, Create Teacher Order, Record Teacher Payment, Add/Withdraw Account Balance, Create Student Order, Review Commissions.
- Optional date-range filter for recent activity.

**Buttons**
- View Details on a card → relevant filtered report/list.
- Quick action → corresponding form.
- Refresh → reloads read-only data.
- Activity row → source detail.

**States**
- Empty activity: “No activity yet” plus quick actions.
- One metric fails: show error on that card, not the entire dashboard.
- Dashboard never posts transactions automatically.

## Screen 2 — Teachers List
**Access:** Sidebar → Teachers.

**Components**
- Search name/contact; active/inactive filter if supported.
- Table: name, contact, outstanding order debt, account balance, pending commission, last activity, status, actions.
- Pagination and sorting.

**Buttons**
- Add Teacher → Add form.
- Open → Teacher Details.
- Edit → Edit form.
- Create Order / Record Payment → relevant form with teacher preselected.
- Deactivate only if status is supported; do not delete teachers with financial history.

**States:** Empty list, no search results, loading, retry on failure. Financial columns must remain distinct.

## Screen 3 — Add/Edit Teacher
**Access:** Teachers List → Add/Edit; Teacher Details → Edit.

**Fields**
- Full name (required).
- Phone/contact (optional or owner-approved required).
- Notes (optional).
- Status (if supported; default active).

**Buttons**
- Save → validate and insert/update teacher profile.
- Cancel → return; warn about unsaved edits.
- Save and Create Order (optional shortcut).

**Database effect**
- Add inserts a teacher only.
- Edit changes profile fields only.
- Neither action creates or changes debt, payments, account transactions, or commissions.

**Success/error**
- Confirm created/updated and link to details.
- Missing name, duplicate warning, or server error; preserve entered values after failure.

## Screen 4 — Teacher Details
**Access:** Teachers List/search → Open.

**Header:** name, contact, status; Edit Profile, Create Order, Record Payment, Add Balance, Withdraw, View Reports.

**Separate financial cards:** order debt, unallocated payments, account balance, pending commission, transferred commission.

**Tabs:** Overview, Orders, Payments & Allocations, Account Transactions, Commissions, Operation History.

**Buttons**
- Create Order / Record Payment / Add / Withdraw → respective form.
- Allocate Payment → selected payment allocation screen.
- View All → relevant tab/list.

**UX:** Card subtitles explicitly explain each amount. Never show a single net balance as the primary figure.

## Screen 5 — Books List
**Access:** Sidebar → Books.

**Components:** search title/code; table with title, code, current price if supported, teacher/commission association if relevant, status, actions.

**Buttons:** Add Book, Open Details, Edit, Use in Order.

**UX:** Book edits apply to future orders. Existing order items retain historical price and commission.

## Screen 6 — Add/Edit Book
**Fields:** title (required), code, current price fields defined by schema, teacher association if needed, commission per copy/value if applicable, notes/status if supported.

**Buttons:** Save, Cancel, Save and Create Order.

**Validation:** required data and nonnegative amounts. Warn that changing price/commission affects new orders only. Do not add stock/inventory fields unless approved.

## Screen 7 — Teacher Orders List
**Access:** Sidebar → Teacher Orders; Teacher Details → Orders.

**Filters:** teacher, date range, status, unpaid/partial/paid, order reference.

**Columns:** reference, date, teacher, total, allocated/paid, remaining debt, status, actions.

**Buttons:** Create Order, Open, Record Payment, View Teacher, Export only if approved.

**Status logic:** Unpaid = zero allocated and debt remains; Partially Paid = some allocation and debt remains; Paid = remaining debt zero. Cancellation requires a correction workflow.

## Screen 8 — Create Teacher Order
**Access:** Orders → Create; Teacher Details → Create Order.

**Fields**
- Teacher selector (required), with search and optional Add Teacher shortcut.
- Item rows: book, quantity, unit price, calculated line total; Add/Remove item.
- Order date/time (default now), optional note/reference.
- Summary: item count, total, initial paid 0, initial debt equal to total.

**Buttons:** Add Item, Remove Item, Review/Save Order, Cancel.

**Confirmation**
Show teacher, item list, saved unit prices, total, and message: “This order becomes teacher debt immediately. Payment and book handover are tracked separately.”

**Database effect:** Create order and all item rows atomically; no payment or account transaction.

**Success:** order reference, total, remaining debt, link to details.

**Errors:** missing teacher/items, invalid quantity/price, unavailable book, duplicate submission, database failure. No partial order.

## Screen 9 — Teacher Order Details
**Access:** Orders List → Open.

**Components:** reference, teacher, date, status, item list, payment allocation history, total/paid/remaining summary, notes/history.

**Buttons:** Record Payment, Allocate Payment (preselect this order), View Teacher, Print/Export if approved, Correct/Cancel via controlled correction flow.

**States:** Show “No payment allocated” when empty; block over-allocation; show read-only state after cancellation/reversal as appropriate.

## Screen 10 — Teacher Payments List
**Access:** Sidebar → Teacher Payments.

**Filters:** teacher, date range, allocation status, reference.

**Columns:** payment reference, date, teacher, received, allocated, unallocated, status.

**Buttons:** Record Payment, Open/Allocate, View Teacher.

**UX:** Unallocated amount is prominent. Payment is not applied to a particular order until allocations are recorded.

## Screen 11 — Record Teacher Payment
**Access:** Payments → Record; Teacher Details → Record Payment.

**Fields:** teacher, amount received (positive), date/time, payment method/reference if supported, notes.

**Summary:** current order debt, current unallocated payments, new payment amount, expected unallocated amount after saving.

**Buttons:** Review/Save Payment, Save and Allocate (allocate only after successful payment creation), Cancel.

**Confirmation:** “This payment will be available for allocation to teacher orders. It will not change the separate teacher account balance.”

**Success:** payment reference, received, allocated 0, unallocated amount, link to allocation.

**Errors:** invalid amount, missing teacher, invalid reference/date, duplicate request, database failure.

## Screen 12 — Payment Details & Allocation
**Access:** Payments List → Allocate; Teacher Details → Payments.

**Header:** reference, teacher, received, allocated, unallocated.

**Allocation grid:** that teacher's orders; order ref/date, total, previously allocated, remaining debt, allocation input. Show total new allocation and payment remainder. Manual allocation by default; oldest-first suggestion only if owner approves.

**Buttons:** Fill Remaining on Selected Order (bounded by debt/payment remainder), Clear Inputs, Review Allocation, Confirm Allocation, Cancel.

**Review:** list every allocation and resulting remaining debt; show payment's unallocated amount after save.

**Validation:** total cannot exceed payment remainder; each order allocation cannot exceed order debt; orders must belong to same teacher; prevent duplicate posting; all rows post atomically.

**Success:** updated payment and orders; links to affected records.

## Screen 13 — Teacher Account Activity
**Access:** Teacher Accounts; Teacher Details → Account Transactions.

**Components:** teacher selector, current account balance, date range, ledger with date, reference, type (deposit/withdrawal/commission transfer/reversal), reason, credit, debit, running balance if reliable, operator.

**Buttons:** Add Balance, Withdraw, Open Transaction, View Teacher.

**UX:** Credit increases account; debit decreases account. Teacher-order debt is not an account ledger debit.

## Screen 14 — Add Teacher Account Balance
**Access:** Account Activity → Add Balance; Teacher Details → Add Balance.

**Fields:** teacher, positive amount, date/time, reason/reference, notes.

**Summary:** current balance, amount to add, expected new balance.

**Buttons:** Review, Confirm Deposit, Cancel.

**Confirmation:** “This increases the separate teacher account balance. It does not pay or reduce teacher-order debt.”

**Database effect:** insert account credit transaction; update cached balance only if schema uses one; audit log.

**Success:** transaction reference and new balance. **Errors:** invalid amount/teacher/reason, duplicate request, database failure.

## Screen 15 — Withdraw Teacher Account Balance
**Access:** Account Activity → Withdraw; Teacher Details → Withdraw.

**Fields:** teacher, positive amount, date/time, reason/reference, notes.

**Summary:** current balance, withdrawal, expected balance; warning if amount exceeds available funds.

**Buttons:** Review Withdrawal, Confirm Withdrawal, Cancel.

**Confirmation:** “This reduces the separate teacher account balance. Teacher-order debt remains unchanged.”

**Validation:** positive amount, sufficient funds if negative balance is not allowed, concurrency-safe balance check, reason if required.

**Success:** transaction reference and new balance. **Errors:** insufficient funds, invalid data, database failure; never show an uncommitted balance.

## Screen 16 — Student Orders List
**Access:** Sidebar → Student Orders.

**Filters:** date range, student identifier/name, book, teacher, payment status, delivery status, order reference.

**Columns:** reference/date, student, items/count, total, paid, remaining receivable, delivery status, commission status, actions.

**Buttons:** Create Student Order, Open, Record Payment, Record Delivery, View Commission.

**UX:** Payment status (unpaid/partial/paid) and delivery status (not/partially/delivered) are separate.

## Screen 17 — Create Student Order
**Access:** Student Orders → Create.

**Fields**
- Student name/approved identifier (required); phone/class/group only if approved.
- Item rows: book, quantity, selling price per copy, associated teacher, commission per copy/value, line total, expected commission.
- Date/time and note/reference.

**Summary:** sale total, initially paid 0 unless payment is separately recorded, receivable equal to total, not delivered, commission status according to confirmed recognition policy.

**Buttons:** Add/Remove Item, Review Order, Save Order, Cancel.

**Confirmation:** “This records the student's request. Payment and delivery are tracked separately.”

**Database effect:** create student order and item rows atomically; preserve historical prices/commission values. Commission record creation depends on the confirmed recognition rule.

**Success:** order reference, total, payment/delivery status, next actions.

**Errors:** missing student/items, invalid quantity/price/commission, missing teacher where needed, database failure; no partial order.

## Screen 18 — Student Order Details
**Access:** Student Orders → Open.

**Components:** reference, student, date, total, payment status, delivery status, items, payment history, delivery history, receivable, commission summary, notes/audit.

**Buttons:** Record Payment, Record Delivery, View Commission, Correct/Cancel through reasoned correction flow.

**UX:** Payment never changes delivery status automatically, and delivery never changes payment status automatically.

## Screen 19 — Record Student Payment
**Access:** Student Order Details → Record Payment.

**Fields:** order, amount, date/time, method/reference if supported, notes.

**Summary:** total, previously paid, remaining, new payment, expected remaining.

**Buttons:** Review Payment, Confirm Payment, Cancel.

**Validation:** positive amount, valid order, block overpayment unless owner approves it. No automatic teacher account credit.

**Success:** payment reference, paid total, remaining receivable. **Errors:** invalid amount, overpayment, database failure.

## Screen 20 — Record Student Delivery
**Access:** Student Order Details → Record Delivery.

**Fields:** order, delivery date/time, quantity delivered per item (or order-level confirmation if schema only supports that), operator, notes.

**Summary:** ordered, previously delivered, deliver now, remaining undelivered.

**Buttons:** Review Delivery, Confirm Delivery, Cancel.

**Validation:** delivered quantity cannot exceed ordered quantity; prevent duplicate delivery; delivery does not record payment.

**Success:** updated delivery status/quantity.

## Screen 21 — Teacher Commission Overview
**Access:** Sidebar → Teacher Commissions; Teacher Details → Commissions.

**Filters:** teacher, date range, student order, book, status (pending/transferred/corrected).

**Summary cards:** eligible total, pending, transferred, adjustments if supported.

**Columns:** commission reference, teacher, source order/item, book, eligible quantity, commission per copy, total, transferred, pending, status.

**Buttons:** Open, Transfer Selected, View Student Order, View Teacher.

**UX:** Pending commission is not teacher account balance.

## Screen 22 — Commission Details
**Access:** Commission Overview → Open.

**Components:** commission reference, teacher, source order/item, eligible quantity, saved commission per copy, total, transferred, pending, status, linked account transaction, correction history.

**Buttons:** Transfer to Account only if pending; View Source Order; View Teacher; Correct/Revoke only via approved correction flow.

**Errors:** already transferred → disable and show transaction; missing source → flag for review; failed transfer leaves commission pending.

## Screen 23 — Transfer Commission to Teacher Account
**Access:** Commission Overview → Transfer Selected; Commission Details → Transfer.

**Selection:** one teacher only; one or more eligible pending commissions.

**Summary:** selected records/count, total, current account balance, expected new balance, warning that records become transferred.

**Buttons:** Review Transfer, Confirm Transfer, Cancel.

**Confirmation:** “Transfer X EGP of commissions to this teacher's account? These commissions cannot be transferred again.”

**Database effect, atomically:** create account credit transaction; mark commissions transferred and link to transaction; add audit log.

**Errors:** already transferred, mixed teachers, invalid source/status, database failure. No partial credit/status changes.

**Success:** transaction reference, total credited, commissions settled, new account balance.

## Screen 24 — Reports Center
**Access:** Sidebar → Reports.

**Reports:** teacher debt summary, teacher orders, teacher payments/allocations, account balances/ledger, student orders, student receivables/payments, delivery, commissions, commission transfers, financial activity.

**Filters:** date range, teacher, book, order/payment/commission status, reference/search.

**Result:** table, explained totals, reporting date/range, source-record links, export only if approved.

**Buttons:** Run Report, Reset Filters, Open Record, Export if approved.

**Accounting requirements:** totals explain included records; correct aggregation avoids duplicate totals from joins; reports reconcile with detail records and are read-only.

**Errors:** invalid range, empty results, query failure with retry.

## Screen 25 — Operation History / Audit Log
**Access:** Sidebar → Operation History; detail screens can open filtered history.

**Filters:** date range, operator, action type, teacher, related order/payment/account transaction/commission, search.

**Columns:** timestamp, operator, action, entity/reference, summary, amount, reason, details.

**Buttons:** Open Details, Filter by Teacher/Order, Export if approved.

**UX:** read-only; never edit financial records from the audit screen; missing information is shown as unavailable, not guessed.

**Minimum logged actions:** teacher creation/edit, teacher order, payment record/allocation, deposit/withdrawal, student order/payment/delivery, commission calculation/adjustment/transfer, reversal/correction.

## Screen 26 — Settings (limited)
**Access:** Sidebar → Settings only if needed.

**Possible fields:** app name, currency display (default EGP), reference format, date/time format, staff access settings only if authentication/roles are approved.

**Buttons:** Save, Reset to Defaults (confirmation).

**Scope:** do not add automated allocation rules, tax logic, inventory, or complex rules engine without approval.

---

# 6. Shared dialogs and patterns
### Financial review dialog
Before posting, show operation, person/order, amount, source/target records, and exact impact on debt/account/student receivable/commission status.

Buttons: Confirm and Save, Back to Edit, Cancel.

### Duplicate protection
Disable submit while saving; use server-side idempotency/deduplication for financial posting. On timeout, advise checking the record before retrying.

### Corrections
No direct deletion of posted financial records. Require reason, show original and impact, create linked reversal/correction, preserve audit trail.

### Forms
Mark required fields, validate inline, keep calculated totals read-only, preserve entered data after errors, use clear date/time defaults and keyboard focus order.

## 7. UI status definitions
- **Unpaid:** no amount applied and obligation remains.
- **Partially paid:** some amount applied; remainder exists.
- **Paid:** remaining amount is zero.
- **Unallocated:** payment received but not assigned to order.
- **Partially allocated:** some assigned, some available.
- **Fully allocated:** payment fully assigned.
- **Not delivered / Partially delivered / Delivered:** based on delivered quantity.
- **Commission pending / transferred:** eligible commission not yet / already credited to account.
- **Reversed/corrected:** linked compensating record exists.
- **Inactive:** not selectable for new operations, if status is supported.

## 8. Critical UX scenarios

### A. Teacher order becomes debt immediately
Create order → review total and explicit debt warning → save → details show total, paid 0, remaining debt = total → account balance unchanged.

### B. Split one teacher payment across orders
Record 1,500 EGP → payment shows 1,500 unallocated → allocate 500/300/700 to three orders → review and confirm → payment fully allocated; orders show remaining 0/0/100; audit records allocation.

### C. Account deposit does not settle orders
Deposit 300 EGP → review says account balance +300, order debt unchanged → confirm → ledger credit appears; debt summary unchanged.

### D. Student order before payment/delivery
Create order → unpaid/not delivered → record payment separately → record delivery separately → each updates only its own status/amount.

### E. Commission transfer
Review pending records → select same teacher's commissions → see amount and expected account balance → confirm → account credit and commission status update atomically → duplicate transfer blocked.

## 9. Visual and accessibility guidance
- Restrained, professional admin dashboard.
- Strong hierarchy and legible typography; avoid decorative clutter.
- Consistent spacing, buttons, forms, and labels.
- Tables for dense records; cards for summaries.
- Align money values and use tabular numerals.
- Status text/icons plus adequate contrast.
- Keyboard-accessible forms/dialogs/tables.
- Avoid ambiguous labels such as “Balance,” “Paid,” or “Due” without context.

## 10. Acceptance checklist
A screen is ready when:
- Navigation and entry points are defined.
- Fields have labels, required/optional status, and validation.
- Every button has a specified action.
- Loading, empty, success, validation, and server-error states exist.
- Financial effects are previewed.
- Different financial concepts are clearly labeled.
- Source/detail links are available.
- Duplicate submissions are guarded.
- Posted financial records cannot be silently deleted/edited.
- Desktop and narrow layouts are considered.
- Accessibility and keyboard use are considered.
- UI behavior matches approved business rules and database schema.

## 11. Decisions to confirm before implementation
1. Commission recognition: order creation, payment, or delivery?
2. Student overpayment allowed?
3. Can teacher account go negative?
4. How are teacher/student cancellations and returns reflected in debt/commission?
5. Manual allocation only, or staff-confirmed oldest-first suggestion?
6. Are student phone/class/group fields needed?
7. Can book price/commission be overridden per order?
8. Which report exports are required?
9. Is staff login/roles required?
10. Which profile edits should be audited?

**End of specification.**
