# System Specification — Library & Teacher Accounting System
**Version:** 1.0  
**Purpose:** Functional reference for implementing the internal library system  
**Database:** PostgreSQL  
**Audience:** Developer / AI coding agent / system owner

---

## 1. System overview

The system is an internal application operated only by the library owner or authorized staff. Teachers and students do not log in and do not use the system directly.

The system manages:
- Teacher records and their book/order history.
- Teacher orders, which become debts as soon as they are recorded.
- Teacher payments and their allocation across teacher orders.
- A separate teacher cash/account balance, with deposits and withdrawals.
- Student book orders, including orders recorded before payment or delivery.
- Teacher commissions earned from student sales.
- Manual transfer of eligible commissions into a teacher's account balance.
- Reports, balances, transaction history, and audit logs.

The application must preserve a traceable financial history. Financial totals must be derived from recorded transactions and allocations, not maintained only by silently overwriting a balance field.

## 2. Core business rules

1. **Internal users only:** Owner/staff use the application. Teachers and students have no login.
2. **Teacher order debt starts immediately:** When a teacher order is saved, its total becomes an amount owed by that teacher, even if the books have not yet been handed over.
3. **Teacher order payments can be partial:** A teacher may pay the full amount, part of it, or pay later.
4. **Payment and allocation are separate concepts:** Record the amount received from a teacher, then allocate that payment to one or more teacher orders. An unallocated amount remains visible until staff assigns it.
5. **Allocation cannot exceed available payment or the outstanding debt of an order.**
6. **Teacher account balance is separate from teacher order debt:** Deposits/withdrawals in the teacher account do not automatically settle teacher orders. The staff member records and manages each process explicitly.
7. **Student orders can exist before payment and delivery:** Creating a student order does not mean it has been paid or delivered.
8. **Student sales generate teacher commission entitlement:** Each sold/ordered copy has a known selling price and teacher commission rate/amount. The commission is calculated and tracked separately.
9. **Commission is not automatically added to the teacher account:** It appears as a pending entitlement. Staff explicitly chooses to transfer eligible commission into the teacher account.
10. **Financial history must be traceable:** Do not delete or silently edit posted payments, allocations, account transactions, or transferred commissions. Correct mistakes through a reversal/correction process and record the reason and operator.
11. **No unnecessary inventory/ERP scope:** This specification does not introduce stock control, teacher portal, rules engine, or other unrequested features.

---

## 3. Shared behavior and validation

### 3.1 Common fields
For every financial or operational record, store where applicable:
- Unique record ID.
- Creation timestamp.
- Staff/user who created the record.
- Status.
- Notes or reference.
- Links to the related teacher, order, student order, payment, or commission.

The precise field names should follow the approved SQL schema.

### 3.2 Validation principles
- Required names and identifiers cannot be empty.
- Amounts must be positive for normal payment/deposit/commission records. Withdrawals may be represented as a positive input amount with a withdrawal transaction type, or as a signed ledger entry—choose one convention consistently.
- Currency is EGP unless the project explicitly adds another currency.
- A record must reference valid existing entities.
- Prevent duplicate commission transfer for the same commission record.
- Prevent allocation beyond a payment's remaining unallocated amount.
- Prevent allocation beyond an order's remaining debt.
- Use database transactions for multi-step financial actions. If any step fails, roll back all steps.
- Keep timestamps and operator identity for auditability.

---

# 4. Functional specifications

## Function 1 — Add a teacher

### Purpose
Create a teacher record so the library can associate orders, payments, account transactions, and commissions with that teacher.

### Inputs
- Teacher full name (required).
- Phone/contact information (optional, if supported by the schema).
- Notes or identifying details (optional).
- Initial active/inactive status, if the system supports status.

### Result
- A teacher record is created.
- The teacher becomes selectable when creating teacher orders or student-sale commission records.
- No debt, account balance, payment, or commission is created merely by adding a teacher.

### Database operations
1. Validate required teacher information.
2. Insert one record into `teachers`.
3. Set default status and creation metadata according to the schema.
4. Return the new teacher ID and saved details.

### Errors / edge cases
- Missing required name: reject.
- Duplicate teacher: warn or reject based on the chosen uniqueness rule; do not silently merge records.
- Database failure: no partial teacher record should remain.

---

## Function 2 — Edit teacher details

### Purpose
Update the teacher's contact or descriptive information without changing financial history.

### Inputs
- Teacher ID.
- Fields to update: name, contact details, notes, status (only fields present in the schema/UI).
- Optional reason for a material change.

### Result
- Teacher profile reflects the new information.
- Existing orders, payments, account transactions, and commissions remain linked to the same teacher and are not recalculated just because profile information changed.

### Database operations
1. Fetch the teacher by ID and confirm it exists.
2. Validate the changed fields.
3. Update the relevant columns in `teachers`.
4. If audit logging is enabled for profile edits, insert a record in `logs` with the changed fields/reason.
5. Return the updated profile.

### Errors / edge cases
- Unknown teacher ID: reject.
- Empty required name: reject.
- Editing contact details must not alter any financial amount.

---

## Function 3 — Create a teacher order and register it as debt

### Purpose
Record books requested by a teacher and immediately add the order's total to the teacher's outstanding debt.

### Inputs
- Teacher ID.
- Order date (default current date/time).
- One or more order items:
  - Book ID.
  - Quantity.
  - Unit price at the time of the order.
- Optional note/reference.

### Result
- Teacher order is saved.
- Order total is calculated from its line items.
- The order is counted as debt immediately, regardless of whether the books were handed over.
- Initial paid amount is zero unless a payment is separately recorded.
- Order status is set to its initial state (e.g. recorded/pending); statuses should be limited to those actually needed by the workflow.

### Database operations
Within one database transaction:
1. Validate teacher exists.
2. Validate every book exists and quantity is greater than zero.
3. Create a record in `teacher_orders`.
4. Insert each line into `teacher_order_items`, preserving the unit price at order time.
5. Calculate/store the order total according to the schema.
6. Record the order's initial financial state (no payment allocation yet).
7. Insert a `logs` entry for the operation if audit logging is used.
8. Commit.

### Calculation
`Order total = sum(quantity × unit price for every order item)`

### Errors / edge cases
- No items: reject.
- Invalid quantity or price: reject.
- Failure inserting any item: roll back the whole order.
- Later book price changes must not change the saved order's historical unit price or total.

---

## Function 4 — Record a teacher payment

### Purpose
Record money received from a teacher against their outstanding teacher-order debt. Recording the payment and allocating it to orders are separate steps.

### Inputs
- Teacher ID.
- Payment amount.
- Payment date/time.
- Payment method/reference (optional, if supported).
- Notes (optional).

### Result
- A teacher payment is recorded.
- The teacher's total received payments increase.
- The amount becomes available for allocation to one or more teacher orders.
- The payment may be fully allocated, partially allocated, or remain unallocated.
- Recording a payment does not automatically alter the separate teacher account balance.

### Database operations
Within one database transaction:
1. Validate teacher exists and payment amount is positive.
2. Insert payment into `teacher_order_payments` (or the approved payment table in the schema).
3. Set initial allocated amount to zero / create no allocation rows yet, depending on schema design.
4. Record operator and timestamp.
5. Insert audit log entry if applicable.
6. Commit.

### Errors / edge cases
- Payment amount must be positive.
- Payment must be linked to the correct teacher.
- Do not treat this payment as a teacher account deposit unless the user explicitly records a separate account transaction.

---

## Function 5 — Allocate a teacher payment across orders

### Purpose
Assign a received payment to specific teacher orders, reducing each order's remaining debt.

### Inputs
- Teacher payment ID.
- One or more allocation rows:
  - Teacher order ID.
  - Amount to allocate to that order.
- Optional allocation note.

### Result
- Each selected order's outstanding debt decreases by its allocation amount.
- The payment's unallocated amount decreases.
- The system shows the paid amount and remaining amount per order.
- Any payment remainder stays unallocated and can be allocated later.

### Database operations
Perform the entire operation atomically:
1. Fetch the payment and its teacher.
2. Calculate remaining unallocated payment amount.
3. Fetch each target order and verify it belongs to the same teacher.
4. Calculate each order's outstanding debt.
5. Validate total new allocations do not exceed:
   - the payment's unallocated amount; or
   - the order's outstanding debt, for each order.
6. Insert allocation records into the payment-allocation structure represented by `teacher_order_payments` or the approved schema's allocation table/relationship.
7. Recalculate or derive payment allocated totals and order paid/outstanding totals.
8. Insert `logs` entry with allocations and operator.
9. Commit.

### Example
Teacher orders:
- Order 1: 500 EGP
- Order 2: 300 EGP
- Order 3: 800 EGP
- Total debt: 1,600 EGP

Teacher pays 1,500 EGP. Staff allocates:
- 500 EGP to Order 1
- 300 EGP to Order 2
- 700 EGP to Order 3

After allocation:
- Order 1 remaining: 0
- Order 2 remaining: 0
- Order 3 remaining: 100
- Payment unallocated: 0
- Teacher total order debt remaining: 100 EGP

### Errors / edge cases
- Payment belongs to another teacher: reject.
- Order belongs to another teacher: reject.
- Allocation exceeds payment remainder: reject.
- Allocation exceeds order debt: reject.
- Duplicate allocation submission: prevent accidental double-posting using transaction-safe validation/idempotency where possible.
- If any allocation is invalid, reject/roll back the entire allocation batch unless the UI intentionally submits separate independent allocations.

---

## Function 6 — Add money to a teacher account balance

### Purpose
Record money added to the teacher's separate account balance. This balance is not the same as their outstanding order debt.

### Inputs
- Teacher ID.
- Amount to add.
- Date/time.
- Reason/reference (required or strongly recommended).
- Notes (optional).

### Result
- Teacher account balance increases by the recorded amount.
- A permanent account transaction is created.
- This operation does not automatically allocate a teacher payment to orders or reduce order debt.

### Database operations
Within one database transaction:
1. Validate teacher exists and amount is positive.
2. Insert a credit/deposit transaction into `account_transactions`.
3. Link it to the teacher's account (`teacher_accounts`) as defined in the schema.
4. Update the account's cached balance if the schema stores one; otherwise derive balance from ledger entries.
5. Insert audit log entry.
6. Commit.

### Errors / edge cases
- Missing reason/reference if required by UI policy: reject or prompt.
- Do not create a transaction without a teacher.
- Ensure retrying a request cannot create duplicate deposits.

---

## Function 7 — Withdraw money from a teacher account balance

### Purpose
Record money taken out of the teacher's separate account.

### Inputs
- Teacher ID.
- Withdrawal amount.
- Date/time.
- Reason/reference.
- Notes (optional).

### Result
- Teacher account balance decreases.
- A withdrawal transaction is recorded.
- Teacher order debt remains unchanged.

### Database operations
Within one database transaction:
1. Validate teacher exists and withdrawal amount is positive.
2. Read the current account balance safely (with row locking or equivalent concurrency protection).
3. Validate sufficient available balance if negative balances are not allowed.
4. Insert a debit/withdrawal record into `account_transactions`.
5. Update cached balance if stored, or derive it from the ledger.
6. Insert audit log entry.
7. Commit.

### Errors / edge cases
- Insufficient balance: reject unless negative account balance is an explicitly approved business rule.
- Concurrent withdrawals must not both spend the same available balance.
- Never delete the withdrawal to “undo” it; use a correcting credit/reversal transaction.

---

## Function 8 — Create a student order before payment or delivery

### Purpose
Record a student's request for books, even when the student has not paid and has not received the books.

### Inputs
- Student name or identifier (as supported by the schema; student does not need a login).
- Order date/time.
- One or more items:
  - Book ID.
  - Quantity.
  - Selling price per copy.
  - Teacher associated with the book/sale, if required for commission calculation.
  - Teacher commission per copy or applicable commission value.
- Optional note/reference.
- Initial payment and delivery status (default unpaid / not delivered).

### Result
- Student order and its items are recorded.
- Order total and expected teacher commission can be calculated.
- The order remains unpaid and/or undelivered until those actions are separately recorded.
- A student order does not automatically credit the teacher account.

### Database operations
Within one database transaction:
1. Validate item data and quantities.
2. Create `student_orders` record.
3. Insert item rows into `student_order_items`.
4. Preserve historical selling price and teacher commission values per item.
5. Calculate/store order total.
6. Initialize payment/delivery status or amounts according to the schema.
7. Create commission entitlement records in `teacher_commissions` only according to the agreed commission-recognition point (see Function 10); do not create duplicate entitlement records.
8. Insert audit log entry.
9. Commit.

### Important design point
The business owner must decide whether commission becomes earned when the student order is recorded, when it is paid, or when copies are delivered. This document does not silently choose that accounting policy. Until that rule is confirmed, the implementation should keep order, payment, delivery, and commission recognition separable and configurable only through an explicit approved rule—not an unrequested rules engine.

---

## Function 9 — Record student payment and delivery separately

### Purpose
Track student collection and book handover independently from order creation.

### Inputs: student payment
- Student order ID.
- Amount received.
- Date/time.
- Payment method/reference (optional).
- Notes (optional).

### Result: student payment
- A payment record is added.
- Paid amount increases.
- Remaining amount is reduced.
- Order can remain partially paid or unpaid.

### Database operations: student payment
1. Validate order exists.
2. Validate amount is positive and does not exceed the allowed payment limit if overpayment is not supported.
3. Insert into `student_order_payments`.
4. Recalculate/derive paid and remaining amounts.
5. Add audit log.
6. Commit transaction.

### Inputs: delivery
- Student order ID.
- Delivered quantity per item, or delivery confirmation/status if the schema tracks only order-level delivery.
- Delivery date/time.
- Staff operator.
- Notes (optional).

### Result: delivery
- Delivery status/quantities are updated.
- Payment status is not automatically changed.
- Delivery does not automatically create a payment.

### Database operations: delivery
1. Validate order and item IDs.
2. Validate delivered quantities do not exceed ordered quantities.
3. Update delivery fields/status in `student_orders` and/or `student_order_items`.
4. Add audit log.
5. Commit transaction.

---

## Function 10 — Calculate teacher commissions from student sales

### Purpose
Calculate and track the amount owed/credited as teacher commission from student sales, separately from the teacher's account balance.

### Inputs
- Student order/item records.
- Teacher associated with each eligible sold item.
- Commission per copy (or commission rate/value explicitly stored in the approved schema).
- Commission eligibility status or recognition event, based on the agreed accounting rule.

### Result
- A commission record is created or updated for each eligible sale/item.
- The system shows:
  - Commission amount earned.
  - Amount already transferred to teacher account.
  - Pending commission amount.
- No teacher account balance changes automatically.

### Calculation example
- Selling price per copy: 65 EGP.
- Teacher commission per copy: 7 EGP.
- Copies eligible for commission: 20.
- Total student sales value: 20 × 65 = 1,300 EGP.
- Teacher commission: 20 × 7 = 140 EGP.

### Database operations
1. Read eligible student order items and their saved commission values.
2. Calculate commission from historical order/item values, not from a later changed book price.
3. Insert or update `teacher_commissions` with links to the relevant teacher and student order/item.
4. Mark the commission as pending/not transferred.
5. Ensure the same eligible item cannot generate the same commission twice.
6. Add audit log if the calculation is a manual action or batch operation.

### Errors / edge cases
- No teacher association or commission value: flag for staff review; do not guess.
- Canceled/returned student orders: commission adjustment policy must be explicitly defined.
- Editing an order after commission posting must not silently rewrite posted financial records; use a correction/reversal path.

---

## Function 11 — Transfer teacher commission into teacher account

### Purpose
Allow staff to manually add pending teacher commissions to the teacher's account balance.

### Inputs
- Teacher ID.
- One or more pending commission record IDs (or an explicitly reviewed total linked to its source records).
- Transfer date/time.
- Optional note/reference.

### Result
- Selected commission amounts are transferred to the teacher account.
- Teacher account balance increases by the transferred amount.
- The commission records become transferred/settled.
- The system prevents the same commission from being transferred twice.

### Database operations
Within one database transaction:
1. Fetch selected commission records and confirm they belong to the teacher.
2. Confirm each is eligible and not already transferred.
3. Sum the selected commission amount.
4. Insert a credit transaction into `account_transactions` linked to the teacher.
5. Update the selected `teacher_commissions` records with transfer/settlement status and transaction reference.
6. Insert audit log containing source commission IDs, total, operator, and timestamp.
7. Commit.

### Errors / edge cases
- Commission already transferred: reject or exclude with a clear message.
- Commission belongs to another teacher: reject.
- If account transaction insert fails, commission status must remain pending (rollback).
- Transfer must be atomic so account balance and commission status cannot disagree.

---

## Function 12 — View teacher account balance and debt summary

### Purpose
Show a teacher's separate account balance and outstanding teacher-order debt clearly and independently.

### Inputs
- Teacher ID.
- Optional date range/filter.

### Result
Display at least:
- Teacher profile.
- Total teacher orders.
- Total teacher-order debt.
- Total payment received against teacher orders.
- Total allocated to orders.
- Total unallocated teacher payments.
- Remaining debt by order and overall.
- Teacher account balance.
- Pending teacher commissions.
- Commissions already transferred.
- Recent account transactions and payment history.

### Database operations
- Read from `teachers`, `teacher_orders`, `teacher_order_items`, teacher payment/allocation records, `teacher_accounts`, `account_transactions`, and `teacher_commissions`.
- Use approved views or aggregation queries.
- This function is read-only and must not create or modify financial records.

### Display warning
Do not combine teacher account balance with teacher-order debt into one net figure unless the UI labels it explicitly as a separate informational calculation. They are different financial concepts.

---

## Function 13 — Reports

### Purpose
Provide operational and financial visibility for the library owner/staff.

### Report types and filters
- Teacher list and profile.
- Teacher orders by date, teacher, and status.
- Outstanding teacher debt by teacher and order.
- Teacher payments received.
- Payment allocation details and unallocated amounts.
- Teacher account balances.
- Account deposits and withdrawals.
- Student orders by date, book, teacher, payment status, and delivery status.
- Student payments and remaining student receivables.
- Teacher commissions: pending, transferred, by teacher, by sale/order, and by date.
- Financial activity within a selected date range.

### Inputs
- Report type.
- Optional start/end date.
- Optional teacher/book/order/status filters.
- Search term.
- Pagination/sort parameters if needed.

### Result
- Table/report with totals and record-level drill-down.
- Export may be added only if included in the project scope.
- Reports are read-only and do not post financial transactions.

### Database operations
- Select/aggregate from relevant tables or approved views.
- Apply filters consistently.
- Avoid counting duplicated joined rows in totals; aggregate at the correct record/item level.
- Use a consistent reporting timestamp/date basis.

---

## Function 14 — View operation history / audit log

### Purpose
Let the owner/staff inspect who performed important operations and when.

### Inputs
- Optional date range.
- Optional operator.
- Optional operation type.
- Optional related teacher/order/payment ID.
- Search term.

### Result
Display a chronological list containing:
- Timestamp.
- Operator.
- Operation/action type.
- Related record/entity.
- Summary of the action.
- Amount, where relevant.
- Reason/note, where available.

### Database operations
- Read from `logs` and related record tables.
- Financial actions should include source IDs and amounts in a structured or reliably searchable format.
- This screen is read-only.

### Audit requirements
Log at minimum:
- Teacher creation/editing.
- Teacher order creation.
- Teacher payment recording and allocation.
- Account deposit/withdrawal.
- Student order creation, payment, and delivery.
- Commission calculation/adjustment.
- Commission transfer to account.
- Reversal/correction actions.

---

## Function 15 — Correct or reverse a posted financial operation

### Purpose
Correct mistakes while preserving an audit trail.

### Inputs
- Original transaction/payment/allocation/commission ID.
- Correction or reversal type.
- Amount, if partial correction is supported.
- Reason (required).
- Operator.

### Result
- Original record remains visible.
- A reversing/correcting record is created and linked to the original.
- Derived balances and outstanding amounts reflect the correction.
- Audit history explains what happened.

### Database operations
Within one transaction:
1. Fetch original record and verify it can be corrected.
2. Validate reversal/correction amount and reason.
3. Insert reversal/correction record or linked compensating transaction.
4. Update status/derived totals as required by schema.
5. Insert audit log referencing original and correction.
6. Commit.

### Important
Do not use hard deletion or silent edits for posted financial records.

---

# 5. Suggested screen list

1. Dashboard / overview.
2. Teachers list.
3. Teacher details and financial summary.
4. Add/edit teacher form.
5. Teacher orders list.
6. Create teacher order.
7. Teacher order details and remaining debt.
8. Record teacher payment.
9. Allocate teacher payment to orders.
10. Teacher account transactions (deposit/withdrawal).
11. Student orders list.
12. Create student order.
13. Student order details (payment and delivery sections).
14. Teacher commission report.
15. Transfer commissions to teacher account.
16. Reports center.
17. Operation/audit history.
18. Correction/reversal screen or action dialog.

---

# 6. Database entities involved

The approved schema currently includes these principal tables:
- `teachers`
- `books`
- `teacher_books`
- `teacher_orders`
- `teacher_order_items`
- `teacher_accounts`
- `account_transactions`
- `teacher_order_payments`
- `student_orders`
- `student_order_items`
- `student_order_payments`
- `teacher_commissions`
- `logs`
- `settings`

Use the actual approved schema to determine exact columns, foreign keys, and whether payment allocation is represented by a dedicated allocation table or by a relationship within the payment structure. This functional document describes required behavior and must not be used to invent columns that do not exist in the schema.

---

# 7. Required accounting invariants

These conditions must always hold:

1. Teacher order total = sum of saved order item quantity × saved unit price.
2. Order outstanding debt = order total − valid allocations/payments applied to that order, subject to the approved schema's payment-allocation model.
3. A payment's total allocations cannot exceed the payment amount.
4. An order's total allocated payment cannot exceed its amount due.
5. Teacher account balance = account credits − account debits (including commission transfers recorded as credits).
6. Teacher account balance is not automatically netted against teacher order debt.
7. Pending commission = eligible commission total − commission amount already transferred/corrected.
8. A commission record can be transferred only once, unless a documented correction/reversal is made.
9. Student order paid amount and delivered quantity are tracked independently.
10. Any multi-record financial operation must be atomic.
11. Reports must reconcile with source records and must not double-count due to joins.
12. Every posted financial correction must be traceable to its original record.

---

# 8. Decisions to confirm before implementation

These are accounting/UI decisions not fully defined by the current business rules. Confirm them with the library owner rather than guessing:

1. **Commission recognition point:** Is commission earned when a student order is created, paid, or delivered?
2. **Student overpayment:** Are student payments allowed to exceed the order total?
3. **Teacher account negative balance:** Is withdrawal blocked when available account balance is insufficient?
4. **Teacher order cancellation/return:** How is debt reversed if an order is canceled or books are returned?
5. **Student cancellation/return:** How are student sales and teacher commissions corrected?
6. **Payment allocation UX:** Does staff allocate a teacher payment manually every time, or should the UI offer a suggested oldest-first allocation that staff confirms? No automatic allocation is assumed by this specification.
7. **Student identity fields:** Is student name sufficient, or does the owner need phone/class/group fields?
8. **Book price and commission editing:** Who can change them, and should changes apply only to new orders? Historical order items should preserve their saved values.
9. **Reports/export:** Which reports need Excel/CSV/PDF export?
10. **Audit scope:** Should all profile edits be logged, or only financial/operational actions?

---

# 9. Implementation acceptance checklist

A function is ready only when:
- Its inputs are validated.
- Its result is visible in the UI.
- The expected database rows/relations are written.
- Financial actions are transaction-safe.
- The record is linked to the correct teacher/order/student order.
- The action is logged where required.
- Invalid inputs and database failures produce clear errors without partial writes.
- A test confirms that totals and balances reconcile.
- A second test confirms the operation cannot be accidentally duplicated.
- Read-only reports do not mutate data.

**End of specification.**
