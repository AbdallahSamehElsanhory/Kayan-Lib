# Claude Code / Claude: Build the Complete Library Management System

You are acting as a senior full-stack engineer, software architect, database engineer, UI/UX designer, and QA engineer. Your task is to **implement the complete working system**, not just produce a plan, mockup, prototype, or static frontend.

I will provide four project reference documents:
1. `Database Schema` — PostgreSQL structure and relationships.
2. `System Specification` — business functions, workflows, and accounting logic.
3. `UI/UX Specification` — screens, navigation, fields, actions, states, and interaction requirements.
4. `API Specification` — endpoints, request/response contracts, validation, errors, and test expectations.

## 1. Source of truth and workflow

- First inspect and read **all four documents completely** before coding.
- Treat them as the primary source of truth for scope and business behavior.
- Cross-check them against each other. Identify contradictions, missing decisions, schema/API mismatches, duplicate requirements, and any unsafe accounting assumptions.
- Do not silently invent business rules or change financial behavior to make implementation easier.
- If a conflict is non-blocking, document the options and choose the safest conservative implementation that preserves history and avoids unintended financial changes. Clearly record the decision in `docs/DECISIONS.md`.
- If a conflict blocks a core financial workflow or could cause incorrect money/debt calculations, stop that specific workflow and ask me a concise question. Continue implementing unrelated, unblocked parts.
- Do not repeatedly ask for approval on ordinary technical choices. Use sound engineering judgment and document them.
- Before coding, create a concise implementation checklist and architecture plan. Then proceed with implementation; do not stop after presenting the plan.

## 2. Deliver the complete application

Build a real, connected, usable application with:
- Frontend UI for all screens and workflows in the UI/UX document.
- Backend/API implementing the API Specification.
- PostgreSQL integration using the supplied schema as the baseline.
- Authentication and authorization for internal library users.
- Validation, error handling, loading states, empty states, success feedback, and audit logging.
- Correct financial transaction handling, server-side calculations, and database safeguards.
- Reports and dashboard metrics reconciled with database records.
- Telegram account-summary feature described in Section 8 below.
- Automated tests for business logic, API workflows, and key user journeys.
- A complete README with setup, environment variables, database initialization/migrations, development, testing, and deployment instructions.

Do not leave core features as TODOs, fake buttons, static demo data, or frontend-only calculations. If a feature cannot be implemented because a required decision or dependency is missing, mark it clearly in the UI/documentation and explain exactly what is needed.

## 3. UI language, layout, and visual design

### Language and RTL
- The entire application must be **Arabic-first and fully RTL**: navigation, headings, forms, tables, dialogs, notifications, validation messages, reports, and printable views.
- Use natural, clear Arabic suitable for a library owner and staff in Egypt.
- Use `dir="rtl"` and RTL-aware layout practices throughout; do not merely right-align text while leaving layout direction incorrect.
- Use Arabic labels consistently. English may remain only where technically appropriate, such as code identifiers or configuration keys.
- Format money clearly in Egyptian pounds (EGP / جنيه) and use consistent Arabic number/date presentation. Avoid ambiguous financial labels.

### Design direction
Create a **Premium Bento** interface:
- Clean, bright, premium, spacious, organized, and professional.
- White as the primary surface color, with subtle neutral gradients and restrained accent colors.
- Bento-style cards and grouped information with clear hierarchy, generous spacing, balanced rounded corners, subtle borders, and refined shadows.
- Professional micro-interactions and smooth transitions, with tasteful entrance/loading animations and subtle hover/focus feedback.
- Animations must feel polished and purposeful, never flashy, childish, distracting, or excessive. Respect `prefers-reduced-motion`.
- Keep the interface practical for daily data entry. Avoid oversized decorative elements, excessive gradients, clutter, and needless animation.
- Use a responsive layout for desktop, tablet, and mobile. The primary workflow is desktop, but mobile screens must remain usable.
- Tables should be readable, with useful filters, search, sorting, pagination, and clear row actions where specified.
- Use clear status badges and consistent visual language for paid/unpaid/partial, delivered/not delivered, active/inactive, and pending/credited.
- Financial metrics must be visually distinct and explicitly labeled.

### Font
- Use **Alexandria** as the primary font across the application.
- Load it reliably (prefer a local/self-hosted font or a supported package/source with appropriate licensing and fallback).
- Ensure Arabic numerals, punctuation, form controls, tables, and generated documents render consistently.

### Library logo
- Add a proper library logo placeholder for a PNG asset, for example:
  `public/images/library-logo.png`
- Use the logo in the login/sidebar/header and any relevant printable/report layout in a consistent way.
- If the image is not supplied yet, display a graceful branded placeholder with no broken-image icon.
- Do not invent or generate a final library logo. Document the exact file path and recommended dimensions in the README.
- Make it easy to replace the placeholder PNG without changing application code.

## 4. Financial and business logic — critical

Follow the supplied specifications exactly and preserve the agreed separation between these figures:
1. **Teacher order debt / amount owed to the library**.
2. **Teacher cash account balance**.
3. **Pending teacher commissions from student sales**.
4. **Student order totals, payments collected, and outstanding student amounts**.

Never merge these into a vague single balance or calculate one by netting unrelated values.

Important rules from the project:
- A teacher order creates the teacher's debt immediately when registered, even if books have not yet been collected.
- Teacher payments are recorded and then allocated to outstanding teacher orders according to the specified workflow.
- Allocation must never exceed payment availability or order outstanding amount.
- Deposits and withdrawals affect the teacher's separate cash account, not teacher order debt.
- Student orders may exist before payment and before delivery.
- Student payment and delivery statuses are independent.
- Teacher commission is calculated from the applicable saved per-copy value and quantity, with historical values snapshotted.
- Commission remains pending until an authorized staff member explicitly credits it to the teacher's account.
- A commission must never be credited twice.
- All financial operations must be atomic, traceable, and protected against duplicate submissions and concurrent over-allocation.
- Use decimal-safe money types, never JavaScript floating-point arithmetic for authoritative financial calculations.
- Never trust totals, balances, paid amounts, outstanding amounts, or commission values submitted by the frontend. Calculate them on the server.
- Do not silently delete posted financial records. Corrections must use a safe reversal/correction mechanism, with permission and audit trail, as specified or approved.
- Add clear confirmation steps for sensitive actions and display before/after or resulting values when helpful.

## 5. Data, security, and architecture

- Use the supplied PostgreSQL schema as the starting point. Do not replace it with an unrelated data model.
- Compare schema columns, constraints, and relations with the four documents. Make only necessary, documented migrations.
- Keep business logic in backend services, not inside UI components or route handlers.
- Use typed request/response contracts and consistent validation.
- Protect all private API routes with authentication and role-based authorization.
- Use secure password hashing, session/token handling, rate limiting for login, and safe error responses.
- Protect against SQL injection, XSS, CSRF where relevant, insecure direct object references, and mass assignment.
- Never expose secrets, password hashes, internal stack traces, or Telegram bot tokens to the browser.
- Add indexes and database constraints where needed for correctness and performance.
- Use migrations or a reliable database setup process. Do not depend on manually editing the database for normal setup.
- Use an audit trail for important actions and financial events.
- Ensure empty database and first-run setup are handled safely. Do not hardcode production credentials or create an insecure public default account.
- Keep configuration in environment variables or secure database settings as appropriate; document which values belong where.

## 6. `.env` file

I will provide or create the `.env` file myself.

- Create a `.env.example` containing **only variable names and safe placeholder values**.
- Include all required configuration keys: database connection, app URL, session/auth secret, and any other required service configuration.
- Do not ask me to paste real secrets into the conversation.
- Do not hardcode credentials, API keys, bot tokens, or database passwords in source code.
- Ensure `.env` is in `.gitignore`.
- Validate required environment variables at startup and provide a clear, safe error message if one is missing.
- Explain in the README exactly where I should place the real `.env` file and how to configure it.
- Never overwrite an existing `.env` file or expose its contents in logs, documentation, screenshots, or generated reports.

## 7. UX behavior and completeness

Implement every screen and function from the UI/UX document, including:
- Correct navigation and back paths.
- Search, filters, pagination, and useful table actions.
- Forms with field-level validation and clear Arabic error messages.
- Confirmation dialogs for destructive or financially sensitive actions.
- Success/error toasts or equivalent feedback.
- Loading states, empty states, disabled states, and retry handling.
- Detail pages that clearly show related orders, payments, allocations, account transactions, and commissions.
- Responsive layouts and accessible keyboard/focus behavior.
- No fake data in production screens. Seed data may be provided only through an explicit development/test seed command.
- Prevent accidental double-click submission of financial actions, while also enforcing server-side idempotency.
- Clearly show when an order is unpaid, partially paid, fully paid, undelivered, partially delivered, or delivered.
- Keep order debt, cash account balance, and pending commission visible as separate labeled figures.

## 8. Telegram: library account settings and teacher account summary

Add a feature to **Library Settings / Account Settings**.

### Editable settings
Provide owner-accessible editable fields:
- Telegram Bot Token
- Owner Telegram Chat ID

These settings must be saved in the library's settings record/table in PostgreSQL, as requested. The token is a secret:
- Never return the full token to the frontend after saving.
- On settings read, return only a masked value and a boolean indicating whether a token is configured.
- Send Telegram messages from the backend only.
- Prefer encrypting the token at rest using a key supplied through an environment variable (for example, a dedicated encryption key). If encryption is not implemented, clearly document the security tradeoff and do not store or log it as plain text without informing me.
- Do not put the bot token in URLs, browser storage, frontend bundles, or logs.
- Add a “Save Settings” action and a “Test Telegram Connection” action.
- Validate the Chat ID and provide clear Arabic success/failure feedback.
- Only OWNER or a permission explicitly approved for this feature can view/edit these settings.

### “Send teacher account details” action
On each teacher's profile/details page, add a button such as:
**إرسال تفاصيل حساب المدرس**

When the owner clicks it:
1. Fetch the teacher's current authoritative financial details from the backend.
2. Build a clean Arabic message suitable for sending to the teacher.
3. Send that message automatically through the configured Telegram bot to the **owner's configured Chat ID**.
4. Show success/failure feedback in the application.
5. Provide a **Copy Message** action so the owner can copy the same generated message and paste it into WhatsApp or another chat to send to the teacher.
6. Do not send the message to the teacher directly. The Telegram recipient is the library owner only.

### Message content
The message should state the amount the teacher currently owes the library, with a transparent breakdown, for example:
- Teacher name.
- Report generation date/time.
- Total value of teacher orders included.
- Payments received and amounts allocated to those orders.
- Outstanding debt due to the library.
- List of outstanding orders with order number/date/total/paid/outstanding.
- Any relevant notes needed to explain the calculation.

The message must clearly say **“مديونية المدرس للمكتبة / المبلغ المستحق للمكتبة”** and not confuse this with:
- The teacher's separate cash account balance.
- Pending teacher commissions from student sales.

Do not subtract cash account balance or pending commission from order debt unless a documented and explicitly approved accounting rule says to do so. If showing those figures for context, put them in separate clearly labeled sections and state they are not included in the debt total.

### Telegram technical behavior
- Use Telegram Bot API securely from backend service code.
- Handle missing token/chat ID, network errors, Telegram API rejection, timeouts, and retry safely.
- Do not create duplicate financial operations when retrying a message send. Telegram sending is a notification action, not an accounting transaction.
- Record a minimal audit event for the request/result without storing the bot token or unnecessary sensitive message content.
- Make the generated message available to the frontend for copying, while keeping the Telegram secret server-side.
- Provide an Arabic preview/confirmation dialog before sending, showing the recipient as the configured owner Chat ID (masked if appropriate), and the exact message to be sent.

## 9. Testing requirements

Write meaningful automated tests, not just superficial snapshots.

At minimum test:
- Authentication and permission restrictions.
- Teacher/book CRUD and inactive records.
- Teacher order creates debt immediately.
- Teacher payment and allocation across multiple orders.
- Allocation limit and same-teacher validation.
- Deposit and withdrawal affect cash account only.
- Insufficient withdrawal balance behavior.
- Student order created unpaid and undelivered.
- Student payments do not change delivery status.
- Delivery does not change payment status.
- Commission calculation and snapshot behavior.
- Manual commission credit and duplicate-credit prevention.
- Idempotency for financial write endpoints.
- Concurrent allocation/withdrawal safeguards where practical.
- Dashboard/report totals reconcile with ledger data.
- Telegram settings masking and permission checks.
- Telegram message generation includes correct debt breakdown and excludes unrelated balances from debt total.
- Telegram send failure does not alter financial data.
- RTL and essential UI flows, including creating orders, recording payments, allocating payments, and crediting commissions.

Use isolated test data and a test database. Never run destructive tests against a real/production database.

## 10. Build quality and developer experience

- Choose a coherent, maintainable stack compatible with the supplied documents and project environment. If an existing repository already has a stack, inspect it and preserve it unless there is a strong documented reason to change.
- Before installing or replacing dependencies, inspect the existing package files and repository structure.
- Keep components reusable and code organized by feature/domain.
- Use strict typing where supported.
- Add linting, formatting, type-checking, and test commands.
- Ensure the app starts without errors and that all required routes/screens are reachable.
- Do not claim a test passed unless you actually ran it and saw it pass.
- If a command cannot run due to environment/dependency constraints, report the exact command and blocker.
- Do not delete unrelated files or rewrite existing project history.
- Do not stop at code generation: run the build, type checks, tests, and resolve failures where possible.

## 11. Required deliverables

Implement the application and provide:
1. Complete source code.
2. PostgreSQL migrations/schema setup aligned with the supplied schema.
3. `.env.example` only; I will supply the real `.env`.
4. README in Arabic, with setup and operation instructions.
5. `docs/DECISIONS.md` listing resolved ambiguities and decisions.
6. `docs/IMPLEMENTATION_STATUS.md` listing completed features, remaining blockers, and tests run.
7. API documentation / OpenAPI file if practical.
8. Automated tests and test setup.
9. Development seed script with clearly fictional sample records, separate from production setup.
10. Clear logo placeholder path and instructions to replace it with the library's PNG.
11. Telegram setup instructions: create/configure bot, obtain owner Chat ID, save settings, test connection, preview and send a teacher summary.
12. Build/run/test commands.

## 12. Definition of done

The project is complete only when:
- The frontend and backend are connected to the PostgreSQL database.
- All specified core workflows work end-to-end.
- Financial calculations and separation of balances are correct and tested.
- The UI is Arabic and RTL throughout, uses Alexandria, and follows the Premium Bento direction.
- Logo placeholder and environment configuration are ready for my own assets/secrets.
- Telegram settings can be edited and saved securely, connection can be tested, and teacher debt summary can be previewed, sent to the owner's Chat ID, and copied.
- No core action is a fake button or a static mock.
- The app builds and the available automated tests pass.
- Setup and remaining decisions are documented clearly.

**Start by reading all four attached specification files and inspecting the existing repository. Then create the implementation checklist and begin building the complete system.**
