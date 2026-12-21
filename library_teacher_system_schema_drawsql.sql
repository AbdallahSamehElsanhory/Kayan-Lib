-- ERD/import-friendly PostgreSQL DDL (DrawSQL-compatible subset)
-- This is for diagram import. Add CHECK constraints, indexes, identity/defaults,
-- and reporting views later in the real PostgreSQL migration.

CREATE TABLE teachers (
    id BIGINT PRIMARY KEY,
    name TEXT NOT NULL,
    phone_number TEXT,
    whatsapp_number TEXT,
    email TEXT,
    notes TEXT,
    is_active BOOLEAN NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE books (
    id BIGINT PRIMARY KEY,
    title TEXT NOT NULL,
    author TEXT,
    edition TEXT,
    description TEXT,
    isbn TEXT,
    is_active BOOLEAN NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE teacher_books (
    id BIGINT PRIMARY KEY,
    teacher_id BIGINT NOT NULL,
    book_id BIGINT NOT NULL,
    library_price NUMERIC(12,2) NOT NULL,
    student_sell_price NUMERIC(12,2) NOT NULL,
    teacher_commission_per_copy NUMERIC(12,2) NOT NULL,
    notes TEXT,
    is_active BOOLEAN NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE teacher_orders (
    id BIGINT PRIMARY KEY,
    order_number TEXT,
    teacher_id BIGINT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    status TEXT NOT NULL,
    notes TEXT,
    created_by TEXT,
    updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE teacher_order_items (
    id BIGINT PRIMARY KEY,
    teacher_order_id BIGINT NOT NULL,
    book_id BIGINT NOT NULL,
    quantity INTEGER NOT NULL,
    unit_price NUMERIC(12,2) NOT NULL,
    item_notes TEXT,
    created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE teacher_accounts (
    id BIGINT PRIMARY KEY,
    teacher_id BIGINT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    notes TEXT
);

CREATE TABLE account_transactions (
    id BIGINT PRIMARY KEY,
    account_id BIGINT NOT NULL,
    transaction_type TEXT NOT NULL,
    amount NUMERIC(12,2) NOT NULL,
    balance_effect NUMERIC(12,2) NOT NULL,
    occurred_at TIMESTAMPTZ NOT NULL,
    payment_method TEXT,
    reference_number TEXT,
    notes TEXT,
    created_by TEXT,
    reverses_transaction_id BIGINT,
    created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE teacher_order_payments (
    id BIGINT PRIMARY KEY,
    teacher_order_id BIGINT NOT NULL,
    account_transaction_id BIGINT NOT NULL,
    amount NUMERIC(12,2) NOT NULL,
    allocated_at TIMESTAMPTZ NOT NULL,
    notes TEXT
);

CREATE TABLE student_orders (
    id BIGINT PRIMARY KEY,
    order_number TEXT,
    teacher_id BIGINT NOT NULL,
    student_name TEXT NOT NULL,
    student_phone TEXT,
    created_at TIMESTAMPTZ NOT NULL,
    status TEXT NOT NULL,
    notes TEXT,
    created_by TEXT,
    updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE student_order_items (
    id BIGINT PRIMARY KEY,
    student_order_id BIGINT NOT NULL,
    book_id BIGINT NOT NULL,
    quantity INTEGER NOT NULL,
    unit_sell_price NUMERIC(12,2) NOT NULL,
    teacher_commission_per_copy NUMERIC(12,2) NOT NULL,
    item_notes TEXT,
    created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE student_order_payments (
    id BIGINT PRIMARY KEY,
    student_order_id BIGINT NOT NULL,
    amount NUMERIC(12,2) NOT NULL,
    paid_at TIMESTAMPTZ NOT NULL,
    payment_method TEXT,
    reference_number TEXT,
    notes TEXT,
    received_by TEXT,
    created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE teacher_commissions (
    id BIGINT PRIMARY KEY,
    teacher_id BIGINT NOT NULL,
    student_order_item_id BIGINT NOT NULL,
    quantity INTEGER NOT NULL,
    commission_per_copy NUMERIC(12,2) NOT NULL,
    total_amount NUMERIC(12,2) NOT NULL,
    status TEXT NOT NULL,
    credited_transaction_id BIGINT,
    created_at TIMESTAMPTZ NOT NULL,
    credited_at TIMESTAMPTZ,
    notes TEXT
);

CREATE TABLE logs (
    id BIGINT PRIMARY KEY,
    event_type TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id BIGINT,
    teacher_id BIGINT,
    title TEXT NOT NULL,
    details JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    created_by TEXT
);

CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    description TEXT,
    updated_at TIMESTAMPTZ NOT NULL
);

ALTER TABLE teacher_books
    ADD CONSTRAINT teacher_books_teacher_fk FOREIGN KEY (teacher_id) REFERENCES teachers(id);
ALTER TABLE teacher_books
    ADD CONSTRAINT teacher_books_book_fk FOREIGN KEY (book_id) REFERENCES books(id);

ALTER TABLE teacher_orders
    ADD CONSTRAINT teacher_orders_teacher_fk FOREIGN KEY (teacher_id) REFERENCES teachers(id);
ALTER TABLE teacher_order_items
    ADD CONSTRAINT teacher_order_items_order_fk FOREIGN KEY (teacher_order_id) REFERENCES teacher_orders(id);
ALTER TABLE teacher_order_items
    ADD CONSTRAINT teacher_order_items_book_fk FOREIGN KEY (book_id) REFERENCES books(id);

ALTER TABLE teacher_accounts
    ADD CONSTRAINT teacher_accounts_teacher_fk FOREIGN KEY (teacher_id) REFERENCES teachers(id);
ALTER TABLE account_transactions
    ADD CONSTRAINT account_transactions_account_fk FOREIGN KEY (account_id) REFERENCES teacher_accounts(id);
ALTER TABLE account_transactions
    ADD CONSTRAINT account_transactions_reversal_fk FOREIGN KEY (reverses_transaction_id) REFERENCES account_transactions(id);

ALTER TABLE teacher_order_payments
    ADD CONSTRAINT teacher_order_payments_order_fk FOREIGN KEY (teacher_order_id) REFERENCES teacher_orders(id);
ALTER TABLE teacher_order_payments
    ADD CONSTRAINT teacher_order_payments_transaction_fk FOREIGN KEY (account_transaction_id) REFERENCES account_transactions(id);

ALTER TABLE student_orders
    ADD CONSTRAINT student_orders_teacher_fk FOREIGN KEY (teacher_id) REFERENCES teachers(id);
ALTER TABLE student_order_items
    ADD CONSTRAINT student_order_items_order_fk FOREIGN KEY (student_order_id) REFERENCES student_orders(id);
ALTER TABLE student_order_items
    ADD CONSTRAINT student_order_items_book_fk FOREIGN KEY (book_id) REFERENCES books(id);
ALTER TABLE student_order_payments
    ADD CONSTRAINT student_order_payments_order_fk FOREIGN KEY (student_order_id) REFERENCES student_orders(id);

ALTER TABLE teacher_commissions
    ADD CONSTRAINT teacher_commissions_teacher_fk FOREIGN KEY (teacher_id) REFERENCES teachers(id);
ALTER TABLE teacher_commissions
    ADD CONSTRAINT teacher_commissions_item_fk FOREIGN KEY (student_order_item_id) REFERENCES student_order_items(id);
ALTER TABLE teacher_commissions
    ADD CONSTRAINT teacher_commissions_transaction_fk FOREIGN KEY (credited_transaction_id) REFERENCES account_transactions(id);

ALTER TABLE logs
    ADD CONSTRAINT logs_teacher_fk FOREIGN KEY (teacher_id) REFERENCES teachers(id);
