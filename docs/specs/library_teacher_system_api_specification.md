# API Specification
## Library & Teacher Financial Management System

**Version:** 1.0  
**Status:** Implementation-ready draft; accounting decisions marked as open must be confirmed with the library owner.  
**API style:** REST / JSON  
**Database:** PostgreSQL  
**Audience:** Backend and frontend developers, Claude/Manus implementation agents, QA

---

## 1. Purpose and Scope

This document defines the HTTP API for the internal library management system. The system is operated by the library owner or authorized staff. Teachers and students do **not** log in or use the API directly.

The API supports:

- Teacher records and teacher-book associations.
- Teacher book orders that create a debt immediately upon registration.
- Teacher payments, payment allocation across outstanding orders, and remaining unallocated payment balance.
- Deposits and withdrawals from a teacher's separate cash account balance.
- Student orders recorded before payment and delivery.
- Student payments and delivery status.
- Teacher commissions/entitlements earned from student sales, kept separate until staff explicitly credit them to the teacher account.
- Reports, balances, account transactions, audit logs, and system settings.

This is not a full inventory/ERP system. Do not add teacher portals, student portals, complex rules engines, or automatic commission-crediting without an explicit change request.

---

## 2. API Conventions

### 2.1 Base URL and versioning

All endpoints are versioned:

`/api/v1`

Example local development URL:

`http://localhost:3000/api/v1`

### 2.2 Content type

Requests and responses use:

`Content-Type: application/json`

### 2.3 Authentication and authorization

All routes except the login/session routes require an authenticated internal user.

Suggested roles:
- `OWNER`: full access, including settings and financial corrections.
- `STAFF`: normal daily operations; permissions for sensitive corrections can be restricted.

The API must not expose public teacher/student access.

### 2.4 Response envelope

Successful single-resource response:

```json
{
  "data": {},
  "meta": {
    "requestId": "req_xxx"
  }
}
```

Successful list response:

```json
{
  "data": [],
  "meta": {
    "page": 1,
    "pageSize": 25,
    "total": 100,
    "requestId": "req_xxx"
  }
}
```

### 2.5 Error envelope

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The request contains invalid data.",
    "details": [
      {
        "field": "amount",
        "reason": "Must be greater than zero."
      }
    ],
    "requestId": "req_xxx"
  }
}
```

Common HTTP status codes:
- `400` malformed request or invalid business operation.
- `401` unauthenticated.
- `403` authenticated but not authorized.
- `404` resource not found.
- `409` duplicate, conflicting state, or financial allocation conflict.
- `422` field validation failure.
- `500` unexpected server error.

### 2.6 Money and dates

- Store and calculate money using PostgreSQL `NUMERIC` / backend decimal types. Never use binary floating-point for money.
- API money values are decimal strings, e.g. `"1500.00"`.
- Currency is EGP unless system settings later support another currency.
- Timestamps are ISO 8601 with timezone; dates use `YYYY-MM-DD`.
- The backend is responsible for authoritative totals and balances. The frontend must not submit calculated totals as trusted values.

### 2.7 Pagination, filtering, and sorting

List endpoints support:
- `page` (default 1)
- `pageSize` (default 25, maximum 100)
- `search`
- `sortBy`
- `sortOrder` (`asc` / `desc`)

Domain-specific filters are listed with each endpoint.

### 2.8 Idempotency and duplicate prevention

Financial write endpoints should accept an `Idempotency-Key` header. Repeating a request with the same key and same payload must return the original result rather than creating a second transaction.

```http
Idempotency-Key: 4b52d9d8-unique-client-operation
```

The backend must also enforce database-level safeguards for duplicate commission crediting and over-allocation. UI button disabling alone is not sufficient.

---

## 3. Core Business Rules

1. Creating a teacher order creates the full order debt immediately, even if the teacher has not collected the books.
2. Teacher orders may be paid fully, partially, or later.
3. A teacher payment is recorded first as a payment/credit. Staff then allocate it to one or more teacher orders.
4. Allocation cannot exceed the payment's available amount or the order's outstanding amount.
5. The teacher's cash account balance is separate from debt owed on teacher orders.
6. Cash deposits and withdrawals are explicit, traceable transactions. They must not silently change order debt.
7. Student orders may be created before payment and before delivery.
8. Student order amount, paid amount, and delivery status are separate concepts.
9. Teacher commission is calculated from eligible student sales using the per-copy commission saved for the book/teacher at the time of the sale.
10. Teacher commissions remain in a separate pending-entitlement section until staff explicitly credits them to the teacher account.
11. Crediting a commission must not be possible twice for the same commission record.
12. Financial history must be traceable. Do not delete or edit posted financial transactions silently. Use reversal/correction records if a correction workflow is approved.
13. All multi-step financial actions must run inside a database transaction.
14. Reports must distinguish:
    - Teacher order debt/outstanding.
    - Teacher cash account balance.
    - Pending teacher commissions.
    - Student sales/collections.
    These must never be combined into one ambiguous “balance.”

---

## 4. Authentication and Session API

### 4.1 Login

`POST /auth/login`

Request:
```json
{
  "username": "staff",
  "password": "********"
}
```

Response:
```json
{
  "data": {
    "user": {
      "id": "uuid",
      "username": "staff",
      "role": "STAFF"
    },
    "session": {
      "expiresAt": "2026-12-22T00:00:00+02:00"
    }
  }
}
```

Behavior:
- Verify credentials using a secure password hash.
- Create secure session or issue access token according to implementation choice.
- Do not reveal whether username or password was incorrect.

Errors: `401 INVALID_CREDENTIALS`, `429 LOGIN_RATE_LIMITED`.

### 4.2 Current session

`GET /auth/me`

Returns the authenticated user's ID, username, role, and allowed permissions.

### 4.3 Logout

`POST /auth/logout`

Invalidates the session/token where applicable.

---

## 5. Teachers API

### 5.1 List teachers

`GET /teachers`

Query parameters:
- `search`: name, phone, notes.
- `status`: active/inactive.
- `page`, `pageSize`, `sortBy`, `sortOrder`.

Response fields per teacher:
```json
{
  "id": "uuid",
  "name": "Teacher Name",
  "phone": "01000000000",
  "notes": null,
  "isActive": true,
  "createdAt": "2026-12-21T10:00:00+02:00",
  "updatedAt": "2026-12-21T10:00:00+02:00"
}
```

### 5.2 Create teacher

`POST /teachers`

Request:
```json
{
  "name": "Teacher Name",
  "phone": "01000000000",
  "notes": "Optional notes"
}
```

Database operations:
- Insert into `teachers`.
- Record audit event.

Validation:
- `name` is required and non-empty.
- Normalize phone format; duplicate phone handling should be configurable or confirmed.
- Do not create an account transaction or debt merely by creating a teacher.

### 5.3 Get teacher details

`GET /teachers/{teacherId}`

Returns teacher profile and summary sections:
- Teacher-order debt/outstanding.
- Teacher cash account balance.
- Pending commission total.
- Recent orders and account transactions.

These figures should come from authoritative queries/views, not stale frontend state.

### 5.4 Update teacher

`PATCH /teachers/{teacherId}`

Request may include:
```json
{
  "name": "Updated Name",
  "phone": "01000000000",
  "notes": "Updated notes",
  "isActive": true
}
```

Behavior:
- Update only supplied editable fields.
- Record audit event.
- Do not alter financial history.

### 5.5 Deactivate teacher

`POST /teachers/{teacherId}/deactivate`

Behavior:
- Set teacher inactive.
- Preserve all historical orders and transactions.
- Prevent new orders by default.
- Existing debt and reports remain accessible.

### 5.6 Reactivate teacher

`POST /teachers/{teacherId}/reactivate`

Behavior:
- Set teacher active.
- Allow new orders subject to permissions.

### 5.7 Teacher book associations

`GET /teachers/{teacherId}/books`

`POST /teachers/{teacherId}/books`

Request:
```json
{
  "bookId": "uuid",
  "purchasePrice": "50.00",
  "teacherCommissionPerCopy": "7.00",
  "isActive": true
}
```

`PATCH /teachers/{teacherId}/books/{teacherBookId}`

`DELETE /teachers/{teacherId}/books/{teacherBookId}`

Rules:
- Association holds the agreed price/commission values for this teacher and book.
- Historical order items and commissions must keep snapshots of the values used when they were created.
- Deleting/deactivating an association must not rewrite historical records.

---

## 6. Books API

### 6.1 List books

`GET /books`

Filters:
- `search`
- `isActive`
- `teacherId`
- pagination/sorting

### 6.2 Create book

`POST /books`

Request:
```json
{
  "title": "Book Title",
  "code": "BK-001",
  "description": "Optional",
  "isActive": true
}
```

Database:
- Insert into `books`.
- Record audit event.

### 6.3 Get book

`GET /books/{bookId}`

### 6.4 Update book

`PATCH /books/{bookId}`

Updates metadata only. Historical order/commission snapshots remain unchanged.

### 6.5 Deactivate/reactivate book

`POST /books/{bookId}/deactivate`  
`POST /books/{bookId}/reactivate`

Deactivation prevents adding it to new orders but does not remove history.

---

## 7. Teacher Orders API

### 7.1 List teacher orders

`GET /teacher-orders`

Filters:
- `teacherId`
- `status`
- `paymentStatus` (`UNPAID`, `PARTIAL`, `PAID`)
- `fromDate`, `toDate`
- `search` (order number/teacher)
- pagination/sorting

Each row includes:
- order ID and number
- teacher
- date
- total
- amount allocated/paid
- outstanding amount
- order status
- payment status

### 7.2 Create teacher order

`POST /teacher-orders`

Request:
```json
{
  "teacherId": "uuid",
  "orderDate": "2026-12-21",
  "notes": "Optional",
  "items": [
    {
      "bookId": "uuid",
      "quantity": 10,
      "unitPrice": "50.00"
    }
  ]
}
```

Backend behavior:
1. Verify teacher is active.
2. Validate all books and quantities.
3. Resolve or validate the agreed price; if user-entered price is allowed, preserve it as an order snapshot.
4. Calculate item totals and order total server-side.
5. Insert `teacher_orders`.
6. Insert `teacher_order_items` with title/price/quantity snapshots as supported by schema.
7. The order total immediately contributes to teacher's outstanding debt.
8. Record audit event.
9. Return the created order and updated summary.

All steps must be atomic.

Validation:
- At least one item.
- Quantity is a positive integer.
- Unit price is non-negative; whether zero is allowed must be confirmed.
- No order is created if any item is invalid.

### 7.3 Get teacher order

`GET /teacher-orders/{orderId}`

Returns order, items, total, allocations, outstanding amount, payment status, and notes.

### 7.4 Update draft teacher order

`PATCH /teacher-orders/{orderId}`

Only permitted before the order is financially posted/locked, if the system uses a draft state. If orders are posted immediately on creation, this endpoint must not modify financial values; use a cancellation/reversal flow instead.

### 7.5 Cancel teacher order

`POST /teacher-orders/{orderId}/cancel`

Request:
```json
{
  "reason": "Entered by mistake"
}
```

Rules:
- Only allow cancellation when consistent with existing payments/allocations.
- If any amount has been allocated or paid, require a defined refund/reversal workflow rather than simply deleting the order.
- Keep order and audit history.
- This endpoint should return `409 ORDER_HAS_PAYMENTS` when the current rules do not allow direct cancellation.

---

## 8. Teacher Payments and Allocation API

### 8.1 Record teacher payment

`POST /teacher-payments`

Headers: `Idempotency-Key` required for financial operation.

Request:
```json
{
  "teacherId": "uuid",
  "amount": "1500.00",
  "paymentDate": "2026-12-21",
  "method": "CASH",
  "reference": null,
  "notes": "Payment for several orders"
}
```

Behavior:
- Validate amount greater than zero.
- Insert payment record in the appropriate payment/accounting table.
- Record the full amount as received from the teacher.
- Do not silently allocate it to orders unless an explicit allocation payload is included in a separately defined operation.
- Return available/unallocated amount.

### 8.2 List teacher payments

`GET /teacher-payments`

Filters:
- `teacherId`
- `fromDate`, `toDate`
- `allocationStatus` (`UNALLOCATED`, `PARTIAL`, `FULLY_ALLOCATED`)
- pagination

### 8.3 Get payment details

`GET /teacher-payments/{paymentId}`

Returns payment amount, allocations, remaining unallocated amount, and transaction history.

### 8.4 Allocate payment to orders

`POST /teacher-payments/{paymentId}/allocations`

Headers: `Idempotency-Key` required.

Request:
```json
{
  "allocations": [
    {
      "teacherOrderId": "order-1-uuid",
      "amount": "500.00"
    },
    {
      "teacherOrderId": "order-2-uuid",
      "amount": "300.00"
    },
    {
      "teacherOrderId": "order-3-uuid",
      "amount": "700.00"
    }
  ]
}
```

Behavior, inside one DB transaction:
1. Lock payment and target orders for update.
2. Verify all orders belong to the same teacher as the payment.
3. Verify payment remaining amount covers all allocations.
4. Verify each order outstanding amount covers its allocation.
5. Insert allocation records in `teacher_order_payments` or equivalent.
6. Update derived payment status/outstanding values through authoritative queries or controlled status updates.
7. Record audit event.
8. Return allocations and any remaining unallocated payment amount.

Example:
- Orders: 500 + 300 + 800 = 1600 EGP debt.
- Payment received: 1500 EGP.
- Allocations: 500, 300, 700.
- Remaining order debt: 100 EGP on order 3.
- Unallocated payment: 0 EGP.

Errors:
- `409 PAYMENT_ALREADY_ALLOCATED_OR_CHANGED`
- `409 ORDER_ALREADY_PAID`
- `409 PAYMENT_EXCEEDS_AVAILABLE_AMOUNT`
- `409 ALLOCATION_EXCEEDS_ORDER_OUTSTANDING`
- `422 ORDER_TEACHER_MISMATCH`

### 8.5 Remove/correct allocation

`POST /teacher-payments/{paymentId}/allocations/{allocationId}/reverse`

Request:
```json
{
  "reason": "Allocation correction"
}
```

Only OWNER or explicitly permitted role. Create a reversal/correction record; do not silently delete posted allocation. Confirm this workflow against the schema before implementation.

---

## 9. Teacher Cash Account API

The teacher cash account is separate from teacher-order debt.

### 9.1 Get account summary

`GET /teachers/{teacherId}/account`

Response:
```json
{
  "data": {
    "teacherId": "uuid",
    "cashBalance": "250.00",
    "totalDeposits": "1000.00",
    "totalWithdrawals": "750.00",
    "lastTransactionAt": "2026-12-21T15:00:00+02:00"
  }
}
```

Do not include order debt or pending commission in `cashBalance`.

### 9.2 Add cash balance

`POST /teachers/{teacherId}/account/deposits`

Request:
```json
{
  "amount": "200.00",
  "date": "2026-12-21",
  "method": "CASH",
  "reference": null,
  "notes": "Cash added to teacher account"
}
```

Behavior:
- Insert an immutable deposit transaction.
- Increase derived cash balance.
- Do not reduce teacher order debt unless a separate allocation operation is performed.
- Record audit event.

### 9.3 Withdraw cash balance

`POST /teachers/{teacherId}/account/withdrawals`

Request:
```json
{
  "amount": "100.00",
  "date": "2026-12-21",
  "method": "CASH",
  "notes": "Cash withdrawal"
}
```

Behavior:
- Lock account/ledger state during validation and posting.
- Ensure available cash balance is sufficient, unless owner-approved negative balances are a business rule.
- Insert immutable withdrawal transaction.
- Reduce derived cash balance.
- Record audit event.

Errors:
- `409 INSUFFICIENT_ACCOUNT_BALANCE`
- `422 AMOUNT_MUST_BE_POSITIVE`

### 9.4 Account transaction history

`GET /teachers/{teacherId}/account/transactions`

Filters:
- `type` (`DEPOSIT`, `WITHDRAWAL`, `COMMISSION_CREDIT`, `ADJUSTMENT`)
- `fromDate`, `toDate`
- pagination

Each transaction includes amount, direction, balance-after if safely derivable, source/reference, notes, created by, and timestamp.

---

## 10. Student Orders API

### 10.1 List student orders

`GET /student-orders`

Filters:
- `studentName`
- `studentPhone`
- `teacherId`
- `bookId`
- `paymentStatus` (`UNPAID`, `PARTIAL`, `PAID`)
- `deliveryStatus` (`NOT_DELIVERED`, `PARTIAL`, `DELIVERED`)
- `fromDate`, `toDate`
- pagination/sorting

### 10.2 Create student order

`POST /student-orders`

Request:
```json
{
  "studentName": "Student Name",
  "studentPhone": "01000000000",
  "orderDate": "2026-12-21",
  "notes": "Optional",
  "items": [
    {
      "bookId": "uuid",
      "teacherId": "uuid",
      "quantity": 20,
      "unitSalePrice": "65.00",
      "teacherCommissionPerCopy": "7.00"
    }
  ]
}
```

Behavior:
1. Validate student identity fields according to the agreed minimum.
2. Validate books/teacher association and prices.
3. Snapshot sale price and teacher commission per copy.
4. Calculate total server-side.
5. Insert student order and items.
6. Create pending teacher commission/entitlement records or make them derivable from sale items, according to schema design.
7. Do not mark paid or delivered automatically.
8. Do not credit commission to teacher account automatically.
9. Record audit event.

Example:
- Sale price per copy: 65 EGP.
- Quantity: 20.
- Student order total: 1300 EGP.
- Teacher commission per copy: 7 EGP.
- Pending teacher entitlement: 140 EGP.

### 10.3 Get student order

`GET /student-orders/{orderId}`

Returns student/order details, items, total, paid amount, outstanding collection, delivery status, and related commission records.

### 10.4 Update student order details

`PATCH /student-orders/{orderId}`

Only update non-financial fields or unposted draft values. Once payments or commission records exist, financial changes must use an approved adjustment/reversal process.

### 10.5 Record student payment

`POST /student-orders/{orderId}/payments`

Request:
```json
{
  "amount": "650.00",
  "paymentDate": "2026-12-21",
  "method": "CASH",
  "reference": null,
  "notes": "Partial payment"
}
```

Behavior:
- Insert payment record.
- Ensure cumulative payment does not exceed order total unless overpayment/refund behavior is explicitly approved.
- Update derived payment status.
- Do not change delivery status.
- Do not credit teacher commission to account.
- Record audit event.

### 10.6 Student payment history

`GET /student-orders/{orderId}/payments`

### 10.7 Mark items delivered

`POST /student-orders/{orderId}/deliveries`

Request:
```json
{
  "items": [
    {
      "studentOrderItemId": "uuid",
      "quantityDelivered": 10
    }
  ],
  "deliveryDate": "2026-12-21",
  "notes": "First batch"
}
```

Behavior:
- Validate delivery quantity does not exceed ordered quantity minus already delivered quantity.
- Insert delivery event/record or update delivery quantity using an auditable model.
- Do not automatically record payment.
- Do not automatically credit teacher commission unless the business owner confirms commission should be earned only upon delivery rather than sale/order registration.

### 10.8 Student order status summary

Payment and delivery statuses must be independent:
- Payment: `UNPAID`, `PARTIAL`, `PAID`.
- Delivery: `NOT_DELIVERED`, `PARTIAL`, `DELIVERED`.

Do not use one combined status that hides whether the student paid or received the books.

---

## 11. Teacher Commission API

### 11.1 List pending commissions

`GET /teacher-commissions`

Filters:
- `teacherId`
- `status` (`PENDING`, `CREDITED`, `REVERSED`)
- `fromDate`, `toDate`
- `studentOrderId`
- pagination

Each commission includes:
- teacher
- student order and item
- book
- quantity eligible
- commission per copy snapshot
- gross commission
- credited amount
- pending amount
- status

### 11.2 Get commission detail

`GET /teacher-commissions/{commissionId}`

### 11.3 Credit commission to teacher account

`POST /teacher-commissions/{commissionId}/credit`

Headers: `Idempotency-Key` required.

Request:
```json
{
  "creditDate": "2026-12-21",
  "notes": "Commission credited to teacher account"
}
```

Behavior, inside one DB transaction:
1. Lock commission record.
2. Verify it is pending and has not been credited before.
3. Determine credit amount from authoritative commission record.
4. Insert a `COMMISSION_CREDIT` teacher account transaction.
5. Mark commission credited or link it to the transaction.
6. Record audit event.
7. Return commission and updated teacher cash account balance.

Errors:
- `409 COMMISSION_ALREADY_CREDITED`
- `409 COMMISSION_NOT_CREDITABLE`
- `404 COMMISSION_NOT_FOUND`

### 11.4 Credit multiple commissions

`POST /teacher-commissions/bulk-credit`

Request:
```json
{
  "commissionIds": ["uuid-1", "uuid-2"],
  "creditDate": "2026-12-21",
  "notes": "Batch credit"
}
```

Rules:
- All-or-nothing transaction.
- Reject duplicates in the request.
- Reject already credited commissions unless an explicit skip behavior is designed.
- Return credited list, total, and updated account balances per teacher.
- This endpoint is optional; implement only if the UI needs batch crediting.

### 11.5 Commission report

`GET /reports/teacher-commissions`

Filters:
- `teacherId`
- `status`
- date range
- book

Returns total earned, total credited, and pending totals with detail rows.

---

## 12. Reports and Dashboard API

### 12.1 Dashboard summary

`GET /dashboard/summary`

Suggested response:
```json
{
  "data": {
    "teacherOrderDebtTotal": "1600.00",
    "teacherCashAccountBalanceTotal": "250.00",
    "pendingTeacherCommissionsTotal": "140.00",
    "studentOrdersSalesTotal": "1300.00",
    "studentPaymentsCollectedTotal": "650.00",
    "studentOrdersOutstandingTotal": "650.00",
    "teacherOrdersCount": 12,
    "studentOrdersCount": 24
  }
}
```

These metrics must be clearly labeled in the UI and never collapsed into one net balance.

### 12.2 Teacher financial summary

`GET /reports/teachers-financial-summary`

Filters:
- `teacherId`
- `fromDate`, `toDate`
- `includeInactive`

Returns per teacher:
- teacher order total
- allocated payments
- order debt outstanding
- account deposits
- account withdrawals
- commission credits
- cash account balance
- pending commissions

### 12.3 Teacher debt report

`GET /reports/teacher-order-debt`

Filters:
- `teacherId`
- `onlyOutstanding`
- `fromDate`, `toDate`

Returns order-level totals, allocations, outstanding, and age of debt.

### 12.4 Student sales report

`GET /reports/student-sales`

Filters:
- `teacherId`
- `bookId`
- `fromDate`, `toDate`
- payment status
- delivery status

Returns ordered quantity, sales total, payments collected, outstanding amount, and teacher commission earned/pending/credited.

### 12.5 Student collections report

`GET /reports/student-collections`

Filters:
- date range
- payment method
- order/teacher

Returns payment records and totals; avoid counting order totals as collected cash.

### 12.6 Account ledger report

`GET /reports/teacher-account-ledger`

Filters:
- `teacherId`
- date range
- transaction type

Returns chronological transactions, opening balance (if supported), signed amounts, closing balance, and source references.

### 12.7 Export

`GET /reports/{reportName}/export?format=csv`

Supported report names should be explicitly allow-listed. CSV export must use the same filters and totals as the screen report. Prevent formula injection in CSV cells.

---

## 13. Settings API

### 13.1 Read settings

`GET /settings`

Returns safe business settings, e.g. currency, default pagination, receipt text, and any explicitly approved defaults.

### 13.2 Update settings

`PATCH /settings`

OWNER only.

Do not allow settings to rewrite historical order prices, commission snapshots, or posted financial transactions.

---

## 14. Audit Log API

### 14.1 List audit events

`GET /audit-logs`

Filters:
- `userId`
- `entityType`
- `entityId`
- `action`
- date range
- pagination

Audit events should record:
- actor/user
- action
- entity and ID
- timestamp
- request ID
- relevant before/after values for non-sensitive fields
- reason for financial correction/reversal

Never log passwords, session tokens, or secrets.

---

## 15. Database Transaction Requirements

The following operations must be atomic:

- Create teacher order + order items.
- Record teacher payment.
- Allocate teacher payment to multiple orders.
- Deposit/withdraw teacher account balance.
- Create student order + order items + commission records/snapshots.
- Record student payment.
- Record delivery quantities/events.
- Credit teacher commission to account.
- Reverse financial allocations/transactions, if implemented.

Use row-level locking or equivalent concurrency protection for:
- payment available amount,
- order outstanding amount,
- teacher account balance,
- commission credit state.

All totals and balances must be calculated on the server from stored transactions/allocations.

---

## 16. Recommended DTO and Validation Rules

- IDs: UUID.
- Required names: trimmed, non-empty, length-limited.
- Phone: store normalized string; do not assume phone is globally unique until client confirms.
- Quantity: integer greater than zero.
- Money: decimal string, max precision consistent with DB schema; normally two decimal places.
- Notes: length-limited plain text.
- Dates: valid ISO date/time.
- Unknown fields: reject or ignore consistently; document implementation choice.
- Never trust `total`, `paidAmount`, `outstandingAmount`, `accountBalance`, or `commissionTotal` sent by frontend.

---

## 17. API Endpoint Inventory

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/auth/login` | Login |
| GET | `/auth/me` | Current session |
| POST | `/auth/logout` | Logout |
| GET/POST | `/teachers` | List/create teachers |
| GET/PATCH | `/teachers/{id}` | Read/update teacher |
| POST | `/teachers/{id}/deactivate` | Deactivate teacher |
| POST | `/teachers/{id}/reactivate` | Reactivate teacher |
| GET/POST | `/teachers/{id}/books` | List/add teacher-book association |
| PATCH/DELETE | `/teachers/{id}/books/{associationId}` | Update/remove association |
| GET/POST | `/books` | List/create books |
| GET/PATCH | `/books/{id}` | Read/update book |
| POST | `/books/{id}/deactivate` | Deactivate book |
| POST | `/books/{id}/reactivate` | Reactivate book |
| GET/POST | `/teacher-orders` | List/create teacher orders |
| GET | `/teacher-orders/{id}` | Order detail |
| POST | `/teacher-orders/{id}/cancel` | Cancel with safeguards |
| GET/POST | `/teacher-payments` | List/record teacher payments |
| GET | `/teacher-payments/{id}` | Payment detail |
| POST | `/teacher-payments/{id}/allocations` | Allocate payment |
| POST | `/teacher-payments/{id}/allocations/{allocationId}/reverse` | Reverse allocation |
| GET | `/teachers/{id}/account` | Cash account summary |
| POST | `/teachers/{id}/account/deposits` | Deposit |
| POST | `/teachers/{id}/account/withdrawals` | Withdraw |
| GET | `/teachers/{id}/account/transactions` | Account ledger |
| GET/POST | `/student-orders` | List/create student orders |
| GET/PATCH | `/student-orders/{id}` | Read/update student order |
| POST | `/student-orders/{id}/payments` | Record student payment |
| GET | `/student-orders/{id}/payments` | Student payment history |
| POST | `/student-orders/{id}/deliveries` | Record delivery |
| GET | `/teacher-commissions` | List commissions |
| GET | `/teacher-commissions/{id}` | Commission detail |
| POST | `/teacher-commissions/{id}/credit` | Credit commission |
| POST | `/teacher-commissions/bulk-credit` | Optional batch credit |
| GET | `/dashboard/summary` | Dashboard metrics |
| GET | `/reports/teachers-financial-summary` | Teacher financial summary |
| GET | `/reports/teacher-order-debt` | Teacher debt report |
| GET | `/reports/student-sales` | Student sales report |
| GET | `/reports/student-collections` | Student collection report |
| GET | `/reports/teacher-account-ledger` | Teacher account ledger |
| GET | `/reports/{name}/export` | Export report |
| GET/PATCH | `/settings` | Read/update settings |
| GET | `/audit-logs` | Audit history |

---

## 18. Acceptance Tests (Minimum)

1. Creating a teacher does not create debt or cash balance.
2. Creating a teacher order immediately increases teacher order debt by the server-calculated total.
3. A payment of 1500 EGP against orders of 500, 300, and 800 EGP can be allocated as 500, 300, and 700; remaining debt is 100 EGP.
4. Allocation cannot exceed payment remaining amount.
5. Allocation cannot exceed an order's outstanding amount.
6. Payment allocation cannot be made to another teacher's order.
7. Deposit increases teacher cash account balance but does not reduce order debt.
8. Withdrawal decreases cash account balance and is rejected when insufficient funds unless negative balance is explicitly approved.
9. Student order can be created unpaid and undelivered.
10. Student payment changes payment status but not delivery status.
11. Delivery changes delivery status but not payment status.
12. Student order of 20 copies at 65 EGP calculates sales as 1300 EGP and commission at 7 EGP/copy as 140 EGP.
13. Commission remains pending until explicit credit action.
14. Crediting the same commission twice is rejected and cannot duplicate the account transaction.
15. Repeating a financial request with the same idempotency key does not duplicate the transaction.
16. Concurrent allocation requests cannot over-allocate the same payment/order.
17. Historical snapshots remain unchanged when current book prices or teacher commission rates are edited.
18. Reports reconcile with the underlying ledger/allocation records.
19. Inactive teachers/books cannot be used in new orders unless an owner-approved exception exists.
20. Financial correction actions require permission, a reason, and an audit trail.

---

## 19. Open Business Decisions Before Final Implementation

Confirm these with the library owner; do not invent answers in code:

1. Can teacher orders be edited after creation, or must they be cancelled/reversed and recreated?
2. What is the exact cancellation/refund procedure when a teacher order has payments?
3. Can a teacher cash account balance go negative?
4. Should student overpayments be rejected, retained as credit, or refunded?
5. Is teacher commission earned at student order creation, payment collection, or delivery? Current draft calculates it from the recorded sale/order and keeps it pending.
6. Can student order items use a price/commission override, or must they always use the teacher-book agreement?
7. Are phone numbers unique, and which student identity fields are required?
8. Can staff reverse a payment, deposit, withdrawal, commission credit, or allocation? Who is allowed?
9. Is batch commission credit required in the first release?
10. Are receipts/printable documents required for teacher payments, student payments, and orders?

---

## 20. Implementation Notes

- Keep controllers/routes thin; put financial logic in service functions.
- Use a single shared transaction boundary for each multi-row financial operation.
- Prefer database constraints and unique indexes alongside application validation.
- Use an audit log for create/update/post/reverse operations.
- Keep frontend presentation states separate from financial source-of-truth data.
- Generate OpenAPI/Swagger documentation from this contract after implementation begins.
- If the actual schema column names differ from this document, map them explicitly in the backend; do not silently change business behavior to fit a naming mismatch.
- Before coding, compare this specification with the approved PostgreSQL schema and the functional/UI specifications, then resolve mismatches in one revision.
