-- ============================================================================
-- Kayan Library & Teacher Accounting System (مكتبة كيان)
-- Complete Consolidated PostgreSQL Schema (Migrations 001 through 009)
-- Target: PostgreSQL 14+ (Tested on PostgreSQL 18)
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Core Tables
-- ----------------------------------------------------------------------------

CREATE TABLE teachers (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name TEXT NOT NULL,
    phone_number TEXT,
    whatsapp_number TEXT,
    email TEXT,
    notes TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE books (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT,
    owner_teacher_id BIGINT REFERENCES teachers(id),
    selling_price NUMERIC(12,2),
    library_price NUMERIC(12,2),
    teacher_commission NUMERIC(12,2),
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT books_prices_nonneg CHECK (
        (selling_price IS NULL OR selling_price >= 0) AND
        (library_price IS NULL OR library_price >= 0) AND
        (teacher_commission IS NULL OR teacher_commission >= 0)
    )
);

CREATE INDEX idx_books_owner_teacher ON books(owner_teacher_id);

CREATE TABLE teacher_books (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    teacher_id BIGINT NOT NULL REFERENCES teachers(id),
    book_id BIGINT NOT NULL REFERENCES books(id),
    library_price NUMERIC(12,2) NOT NULL CHECK (library_price >= 0),
    student_sell_price NUMERIC(12,2) NOT NULL CHECK (student_sell_price >= 0),
    teacher_commission_per_copy NUMERIC(12,2) NOT NULL CHECK (teacher_commission_per_copy >= 0),
    notes TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT teacher_books_teacher_book_unique UNIQUE (teacher_id, book_id)
);

CREATE TABLE teacher_orders (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_number TEXT,
    teacher_id BIGINT NOT NULL REFERENCES teachers(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    status TEXT NOT NULL,
    notes TEXT,
    created_by TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE teacher_order_items (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    teacher_order_id BIGINT NOT NULL REFERENCES teacher_orders(id),
    book_id BIGINT NOT NULL REFERENCES books(id),
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_price NUMERIC(12,2) NOT NULL CHECK (unit_price >= 0),
    item_notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE teacher_accounts (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    teacher_id BIGINT NOT NULL UNIQUE REFERENCES teachers(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    notes TEXT
);

CREATE TABLE account_transactions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    account_id BIGINT NOT NULL REFERENCES teacher_accounts(id),
    transaction_type TEXT NOT NULL,
    amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
    balance_effect NUMERIC(12,2) NOT NULL,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    payment_method TEXT CHECK (payment_method IS NULL OR payment_method IN ('CASH', 'VODAFONE_CASH', 'INSTA_PAY', 'FAWRY', 'OTHER')),
    reference_number TEXT,
    notes TEXT,
    created_by TEXT,
    reverses_transaction_id BIGINT REFERENCES account_transactions(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT account_transactions_check CHECK (
        (transaction_type IN ('DEPOSIT', 'COMMISSION_CREDIT') AND balance_effect = amount) OR
        (transaction_type IN ('WITHDRAWAL', 'COMMISSION_REVERSAL', 'DEBT_SETTLEMENT') AND balance_effect = -amount) OR
        (transaction_type = 'TEACHER_PAYMENT' AND balance_effect = 0)
    )
);

CREATE UNIQUE INDEX account_tx_unique_cash_reversal
    ON account_transactions(reverses_transaction_id)
    WHERE reverses_transaction_id IS NOT NULL AND transaction_type IN ('DEPOSIT', 'WITHDRAWAL');

CREATE TABLE teacher_order_payments (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    teacher_order_id BIGINT NOT NULL REFERENCES teacher_orders(id),
    account_transaction_id BIGINT NOT NULL REFERENCES account_transactions(id),
    amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
    allocated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    notes TEXT
);

CREATE TABLE teacher_order_payment_reversals (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    allocation_id BIGINT NOT NULL UNIQUE REFERENCES teacher_order_payments(id),
    amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
    reason TEXT NOT NULL CHECK (btrim(reason) <> ''),
    created_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE student_orders (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_number TEXT,
    teacher_id BIGINT NOT NULL REFERENCES teachers(id),
    student_name TEXT NOT NULL,
    student_phone TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    status TEXT NOT NULL,
    notes TEXT,
    created_by TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE student_order_items (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    student_order_id BIGINT NOT NULL REFERENCES student_orders(id),
    book_id BIGINT NOT NULL REFERENCES books(id),
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_sell_price NUMERIC(12,2) NOT NULL CHECK (unit_sell_price >= 0),
    teacher_commission_per_copy NUMERIC(12,2) NOT NULL CHECK (teacher_commission_per_copy >= 0),
    item_notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE student_order_payments (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    student_order_id BIGINT NOT NULL REFERENCES student_orders(id),
    amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
    paid_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    payment_method TEXT CHECK (payment_method IS NULL OR payment_method IN ('CASH', 'VODAFONE_CASH', 'INSTA_PAY', 'FAWRY', 'OTHER')),
    reference_number TEXT,
    notes TEXT,
    received_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE student_deliveries (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    student_order_item_id BIGINT NOT NULL REFERENCES student_order_items(id),
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    delivered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    delivered_by TEXT,
    notes TEXT
);

CREATE TABLE student_cancellations (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    student_order_id BIGINT NOT NULL REFERENCES student_orders(id),
    reason TEXT NOT NULL CHECK (btrim(reason) <> ''),
    created_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE student_cancellation_items (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    cancellation_id BIGINT NOT NULL REFERENCES student_cancellations(id),
    student_order_item_id BIGINT NOT NULL REFERENCES student_order_items(id),
    quantity INTEGER NOT NULL CHECK (quantity > 0)
);

CREATE TABLE student_refunds (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    student_order_id BIGINT NOT NULL REFERENCES student_orders(id),
    amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
    refunded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    payment_method TEXT CHECK (payment_method IS NULL OR payment_method IN ('CASH', 'VODAFONE_CASH', 'INSTA_PAY', 'FAWRY', 'OTHER')),
    notes TEXT,
    created_by TEXT
);

CREATE TABLE teacher_commissions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    teacher_id BIGINT NOT NULL REFERENCES teachers(id),
    student_order_item_id BIGINT NOT NULL UNIQUE REFERENCES student_order_items(id),
    quantity INTEGER NOT NULL,
    commission_per_copy NUMERIC(12,2) NOT NULL,
    total_amount NUMERIC(12,2) NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('PENDING', 'CONFIRMED', 'CREDITED', 'REVERSED')),
    credited_transaction_id BIGINT REFERENCES account_transactions(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    confirmed_at TIMESTAMPTZ,
    confirmed_by TEXT,
    credited_at TIMESTAMPTZ,
    notes TEXT,
    CHECK (total_amount = quantity * commission_per_copy),
    CHECK ((status = 'CREDITED') = (credited_transaction_id IS NOT NULL))
);

CREATE TABLE commission_reversals (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    commission_id BIGINT NOT NULL REFERENCES teacher_commissions(id),
    cancellation_item_id BIGINT NOT NULL UNIQUE REFERENCES student_cancellation_items(id),
    amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
    account_transaction_id BIGINT REFERENCES account_transactions(id)
);

CREATE TABLE commission_recoveries (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    reversal_id BIGINT NOT NULL UNIQUE REFERENCES commission_reversals(id),
    teacher_id BIGINT NOT NULL REFERENCES teachers(id),
    amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE recovery_settlements (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    recovery_id BIGINT NOT NULL REFERENCES commission_recoveries(id),
    amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
    account_transaction_id BIGINT REFERENCES account_transactions(id),
    created_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE logs (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    event_type TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id BIGINT,
    teacher_id BIGINT REFERENCES teachers(id),
    title TEXT NOT NULL,
    details JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by TEXT
);

CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    description TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE users (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('OWNER', 'STAFF', 'TEACHER')),
    teacher_id BIGINT REFERENCES teachers(id),
    is_active BOOLEAN NOT NULL DEFAULT true,
    display_name TEXT,
    token_version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT users_teacher_role_link CHECK (
        (role = 'TEACHER' AND teacher_id IS NOT NULL) OR (role <> 'TEACHER')
    )
);

CREATE TABLE idempotency_keys (
    key TEXT PRIMARY KEY,
    request_hash TEXT NOT NULL,
    response JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 2. Views
-- ----------------------------------------------------------------------------

CREATE VIEW v_teacher_order_debt AS
SELECT
    o.id AS order_id,
    o.teacher_id,
    i.total,
    coalesce(p.paid, 0) AS paid,
    i.total - coalesce(p.paid, 0) AS outstanding
FROM teacher_orders o
JOIN (
    SELECT teacher_order_id, sum(quantity * unit_price) AS total
    FROM teacher_order_items
    GROUP BY 1
) i ON i.teacher_order_id = o.id
LEFT JOIN (
    SELECT tp.teacher_order_id, sum(tp.amount) AS paid
    FROM teacher_order_payments tp
    LEFT JOIN teacher_order_payment_reversals r ON r.allocation_id = tp.id
    WHERE r.id IS NULL
    GROUP BY 1
) p ON p.teacher_order_id = o.id
WHERE o.status <> 'CANCELLED';

CREATE VIEW v_teacher_orders AS
SELECT
    o.id AS order_id,
    o.order_number,
    o.teacher_id,
    t.name AS teacher_name,
    o.status,
    o.created_at,
    o.updated_at,
    o.notes,
    o.created_by,
    coalesce(i.total, 0) AS total,
    coalesce(p.paid, 0) AS paid,
    CASE WHEN o.status = 'CANCELLED' THEN 0 ELSE greatest(coalesce(i.total, 0) - coalesce(p.paid, 0), 0) END AS outstanding,
    CASE
        WHEN o.status = 'CANCELLED' THEN 'CANCELLED'
        WHEN coalesce(p.paid, 0) >= coalesce(i.total, 0) AND coalesce(i.total, 0) > 0 THEN 'PAID'
        WHEN coalesce(p.paid, 0) > 0 THEN 'PARTIAL'
        ELSE 'UNPAID'
    END AS payment_status
FROM teacher_orders o
JOIN teachers t ON t.id = o.teacher_id
LEFT JOIN (
    SELECT teacher_order_id, sum(quantity * unit_price) AS total
    FROM teacher_order_items
    GROUP BY 1
) i ON i.teacher_order_id = o.id
LEFT JOIN (
    SELECT tp.teacher_order_id, sum(tp.amount) AS paid
    FROM teacher_order_payments tp
    LEFT JOIN teacher_order_payment_reversals r ON r.allocation_id = tp.id
    WHERE r.id IS NULL
    GROUP BY 1
) p ON p.teacher_order_id = o.id;

CREATE VIEW v_teacher_payments AS
SELECT
    x.id,
    a.teacher_id,
    t.name AS teacher_name,
    x.amount,
    coalesce(al.allocated, 0) AS allocated,
    x.amount - coalesce(al.allocated, 0) AS unallocated,
    CASE
        WHEN coalesce(al.allocated, 0) >= x.amount THEN 'FULLY_ALLOCATED'
        WHEN coalesce(al.allocated, 0) > 0 THEN 'PARTIAL'
        ELSE 'UNALLOCATED'
    END AS allocation_status,
    x.payment_method,
    x.reference_number,
    x.notes,
    x.created_by,
    x.occurred_at,
    x.created_at
FROM account_transactions x
JOIN teacher_accounts a ON a.id = x.account_id
JOIN teachers t ON t.id = a.teacher_id
LEFT JOIN (
    SELECT tp.account_transaction_id, sum(tp.amount) AS allocated
    FROM teacher_order_payments tp
    LEFT JOIN teacher_order_payment_reversals r ON r.allocation_id = tp.id
    WHERE r.id IS NULL
    GROUP BY 1
) al ON al.account_transaction_id = x.id
WHERE x.transaction_type = 'TEACHER_PAYMENT';

CREATE VIEW v_student_orders AS
SELECT
    o.id,
    o.teacher_id,
    t.name AS teacher,
    o.student_name,
    o.created_at,
    i.total,
    p.paid,
    r.refunded,
    greatest(i.total - p.paid + r.refunded, 0) AS outstanding,
    greatest(p.paid - r.refunded - i.total, 0) AS refund_due,
    i.ordered,
    d.delivered,
    i.cancelled,
    o.order_number,
    o.student_phone,
    o.notes,
    CASE
        WHEN i.ordered > 0 AND i.cancelled >= i.ordered AND p.paid <= r.refunded THEN 'CANCELLED'
        WHEN i.total > 0 AND (p.paid - r.refunded) >= i.total THEN 'PAID'
        WHEN (p.paid - r.refunded) > 0 THEN 'PARTIAL'
        ELSE 'UNPAID'
    END AS payment_status,
    CASE
        WHEN i.ordered > 0 AND i.cancelled >= i.ordered THEN 'CANCELLED'
        WHEN d.delivered > 0 AND d.delivered >= (i.ordered - i.cancelled) THEN 'DELIVERED'
        WHEN d.delivered > 0 THEN 'PARTIAL'
        ELSE 'NOT_DELIVERED'
    END AS delivery_status,
    o.created_by,
    o.updated_at
FROM student_orders o
JOIN teachers t ON t.id = o.teacher_id
CROSS JOIN LATERAL (
    SELECT
        coalesce(sum((s.quantity - c.q) * s.unit_sell_price), 0) AS total,
        coalesce(sum(s.quantity), 0) AS ordered,
        coalesce(sum(c.q), 0) AS cancelled
    FROM student_order_items s
    CROSS JOIN LATERAL (
        SELECT coalesce(sum(quantity), 0) AS q
        FROM student_cancellation_items
        WHERE student_order_item_id = s.id
    ) c
    WHERE s.student_order_id = o.id
) i
CROSS JOIN LATERAL (
    SELECT coalesce(sum(amount), 0) AS paid
    FROM student_order_payments
    WHERE student_order_id = o.id
) p
CROSS JOIN LATERAL (
    SELECT coalesce(sum(amount), 0) AS refunded
    FROM student_refunds
    WHERE student_order_id = o.id
) r
CROSS JOIN LATERAL (
    SELECT coalesce(sum(x.quantity), 0) AS delivered
    FROM student_deliveries x
    JOIN student_order_items s ON s.id = x.student_order_item_id
    WHERE s.student_order_id = o.id
) d;

CREATE VIEW v_commissions AS
SELECT
    c.id,
    c.teacher_id,
    c.status,
    c.total_amount - coalesce(rev.amount, 0) AS net,
    t.name AS teacher_name,
    si.student_order_id,
    c.student_order_item_id,
    so.student_name,
    so.order_number AS student_order_number,
    si.book_id,
    b.title AS book_title,
    c.quantity,
    c.commission_per_copy,
    c.total_amount,
    coalesce(rev.amount, 0) AS reversed_amount,
    c.credited_transaction_id,
    c.created_at,
    c.confirmed_at,
    c.confirmed_by,
    c.credited_at,
    c.notes
FROM teacher_commissions c
JOIN teachers t ON t.id = c.teacher_id
JOIN student_order_items si ON si.id = c.student_order_item_id
JOIN student_orders so ON so.id = si.student_order_id
JOIN books b ON b.id = si.book_id
LEFT JOIN (
    SELECT commission_id, sum(amount) AS amount
    FROM commission_reversals
    GROUP BY 1
) rev ON rev.commission_id = c.id;

CREATE VIEW v_recoveries AS
SELECT
    r.id,
    r.teacher_id,
    t.name AS teacher,
    r.amount,
    r.amount - coalesce((SELECT sum(amount) FROM recovery_settlements WHERE recovery_id = r.id), 0) AS due
FROM commission_recoveries r
JOIN teachers t ON t.id = r.teacher_id;

CREATE VIEW v_teacher_summary AS
SELECT
    t.id AS teacher_id,
    (SELECT coalesce(sum(outstanding), 0) FROM v_teacher_order_debt d WHERE d.teacher_id = t.id) AS order_debt,
    (SELECT coalesce(sum(x.balance_effect), 0) FROM account_transactions x JOIN teacher_accounts a ON a.id = x.account_id WHERE a.teacher_id = t.id) AS cash_balance,
    (SELECT coalesce(sum(net), 0) FROM v_commissions c WHERE c.teacher_id = t.id AND c.status = 'PENDING') AS pending_commission,
    (SELECT coalesce(sum(vp.unallocated), 0) FROM v_teacher_payments vp WHERE vp.teacher_id = t.id) AS unallocated_payments,
    (SELECT coalesce(sum(c.total_amount), 0) FROM teacher_commissions c WHERE c.teacher_id = t.id AND c.status = 'CREDITED') AS credited_commission,
    (SELECT coalesce(sum(vr.due), 0) FROM v_recoveries vr WHERE vr.teacher_id = t.id) AS recovery_due,
    (SELECT coalesce(sum(net), 0) FROM v_commissions c WHERE c.teacher_id = t.id AND c.status = 'CONFIRMED') AS confirmed_commission
FROM teachers t;

-- ----------------------------------------------------------------------------
-- 3. Functions & Triggers (Financial Safeguards & Immutability)
-- ----------------------------------------------------------------------------

CREATE FUNCTION immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'POSTED_RECORD_IMMUTABLE';
END $$;

CREATE FUNCTION guard_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM 1 FROM teacher_accounts WHERE id = NEW.account_id FOR UPDATE;
    IF NEW.balance_effect < 0 AND (
        SELECT coalesce(sum(balance_effect), 0) FROM account_transactions WHERE account_id = NEW.account_id
    ) + NEW.balance_effect < 0 THEN
        RAISE EXCEPTION 'INSUFFICIENT_ACCOUNT_BALANCE';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER t BEFORE INSERT ON account_transactions FOR EACH ROW EXECUTE FUNCTION guard_ledger();

CREATE FUNCTION guard_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p record; o record;
BEGIN
    SELECT x.amount, x.transaction_type, a.teacher_id INTO p
        FROM account_transactions x
        JOIN teacher_accounts a ON a.id = x.account_id
        WHERE x.id = NEW.account_transaction_id FOR UPDATE OF x;
    SELECT teacher_id, status INTO o FROM teacher_orders WHERE id = NEW.teacher_order_id FOR UPDATE;
    IF p.transaction_type NOT IN ('TEACHER_PAYMENT', 'DEBT_SETTLEMENT') THEN RAISE EXCEPTION 'NOT_A_PAYMENT'; END IF;
    IF p.teacher_id <> o.teacher_id THEN RAISE EXCEPTION 'ORDER_TEACHER_MISMATCH'; END IF;
    IF o.status = 'CANCELLED' THEN RAISE EXCEPTION 'ORDER_CANCELLED'; END IF;
    IF NEW.amount + (
        SELECT coalesce(sum(tp.amount), 0)
        FROM teacher_order_payments tp
        LEFT JOIN teacher_order_payment_reversals r ON r.allocation_id = tp.id
        WHERE tp.account_transaction_id = NEW.account_transaction_id AND r.id IS NULL
    ) > p.amount THEN
        RAISE EXCEPTION 'PAYMENT_EXCEEDS_AVAILABLE_AMOUNT';
    END IF;
    IF NEW.amount + (
        SELECT coalesce(sum(tp.amount), 0)
        FROM teacher_order_payments tp
        LEFT JOIN teacher_order_payment_reversals r ON r.allocation_id = tp.id
        WHERE tp.teacher_order_id = NEW.teacher_order_id AND r.id IS NULL
    ) > (
        SELECT coalesce(sum(quantity * unit_price), 0)
        FROM teacher_order_items
        WHERE teacher_order_id = NEW.teacher_order_id
    ) THEN
        RAISE EXCEPTION 'ALLOCATION_EXCEEDS_ORDER_OUTSTANDING';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER t BEFORE INSERT ON teacher_order_payments FOR EACH ROW EXECUTE FUNCTION guard_allocation();

CREATE FUNCTION guard_allocation_reversal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE a record;
BEGIN
    SELECT id, amount INTO a FROM teacher_order_payments WHERE id = NEW.allocation_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'ALLOCATION_NOT_FOUND'; END IF;
    IF NEW.amount <> a.amount THEN RAISE EXCEPTION 'REVERSAL_AMOUNT_MISMATCH'; END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER g BEFORE INSERT ON teacher_order_payment_reversals FOR EACH ROW EXECUTE FUNCTION guard_allocation_reversal();

CREATE FUNCTION guard_student_payment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM 1 FROM student_orders WHERE id = NEW.student_order_id FOR UPDATE;
    IF NEW.amount > (SELECT outstanding FROM v_student_orders WHERE id = NEW.student_order_id) THEN
        RAISE EXCEPTION 'OVERPAYMENT';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER t BEFORE INSERT ON student_order_payments FOR EACH ROW EXECUTE FUNCTION guard_student_payment();

CREATE FUNCTION guard_refund() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM 1 FROM student_orders WHERE id = NEW.student_order_id FOR UPDATE;
    IF NEW.amount > (SELECT refund_due FROM v_student_orders WHERE id = NEW.student_order_id) THEN
        RAISE EXCEPTION 'REFUND_EXCEEDS_DUE';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER g BEFORE INSERT ON student_refunds FOR EACH ROW EXECUTE FUNCTION guard_refund();

CREATE FUNCTION guard_delivery() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE i record;
BEGIN
    SELECT * INTO i FROM student_order_items WHERE id = NEW.student_order_item_id;
    PERFORM 1 FROM student_orders WHERE id = i.student_order_id FOR UPDATE;
    IF TG_TABLE_NAME = 'student_cancellation_items' THEN
        IF (SELECT student_order_id FROM student_cancellations WHERE id = NEW.cancellation_id) <> i.student_order_id THEN
            RAISE EXCEPTION 'ITEM_ORDER_MISMATCH';
        END IF;
    END IF;
    IF NEW.quantity + (SELECT coalesce(sum(quantity), 0) FROM student_deliveries WHERE student_order_item_id = i.id)
      + (SELECT coalesce(sum(quantity), 0) FROM student_cancellation_items WHERE student_order_item_id = i.id) > i.quantity THEN
        RAISE EXCEPTION 'QUANTITY_NOT_AVAILABLE';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER g BEFORE INSERT ON student_deliveries FOR EACH ROW EXECUTE FUNCTION guard_delivery();
CREATE TRIGGER g BEFORE INSERT ON student_cancellation_items FOR EACH ROW EXECUTE FUNCTION guard_delivery();

CREATE FUNCTION add_commission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO teacher_commissions(teacher_id, student_order_item_id, quantity, commission_per_copy, total_amount, status)
    SELECT teacher_id, NEW.id, NEW.quantity, NEW.teacher_commission_per_copy, NEW.quantity * NEW.teacher_commission_per_copy, 'PENDING'
    FROM student_orders WHERE id = NEW.student_order_id;
    RETURN NEW;
END $$;

CREATE TRIGGER commission AFTER INSERT ON student_order_items FOR EACH ROW EXECUTE FUNCTION add_commission();

CREATE FUNCTION reverse_commission() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c record; amt numeric(12,2); take numeric(12,2) := 0; acc bigint; tx bigint; rev bigint;
BEGIN
    SELECT * INTO c FROM teacher_commissions WHERE student_order_item_id = NEW.student_order_item_id FOR UPDATE;
    amt := NEW.quantity * c.commission_per_copy;
    IF coalesce(amt, 0) = 0 THEN RETURN NEW; END IF;
    IF c.status = 'CREDITED' THEN
        SELECT account_id INTO acc FROM account_transactions WHERE id = c.credited_transaction_id;
        PERFORM 1 FROM teacher_accounts WHERE id = acc FOR UPDATE;
        SELECT least(amt, greatest(coalesce(sum(balance_effect), 0), 0)) INTO take FROM account_transactions WHERE account_id = acc;
        IF take > 0 THEN
            INSERT INTO account_transactions(account_id, transaction_type, amount, balance_effect, reverses_transaction_id, notes)
            VALUES(acc, 'COMMISSION_REVERSAL', take, -take, c.credited_transaction_id, 'cancellation ' || NEW.cancellation_id)
            RETURNING id INTO tx;
        END IF;
    END IF;
    INSERT INTO commission_reversals(commission_id, cancellation_item_id, amount, account_transaction_id)
    VALUES(c.id, NEW.id, amt, tx) RETURNING id INTO rev;
    IF c.status = 'CREDITED' AND amt > take THEN
        INSERT INTO commission_recoveries(reversal_id, teacher_id, amount) VALUES(rev, c.teacher_id, amt - take);
    END IF;
    IF c.status IN ('PENDING', 'CONFIRMED') AND (SELECT sum(amount) FROM commission_reversals WHERE commission_id = c.id) = c.total_amount THEN
        UPDATE teacher_commissions SET status = 'REVERSED' WHERE id = c.id;
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER r AFTER INSERT ON student_cancellation_items FOR EACH ROW EXECUTE FUNCTION reverse_commission();

CREATE FUNCTION guard_teacher_cancel() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.status = 'CANCELLED' AND NEW.status = 'CANCELLED' THEN
        RAISE EXCEPTION 'ORDER_CANCELLED';
    END IF;
    IF NEW.status = 'CANCELLED' AND EXISTS (
        SELECT 1 FROM teacher_order_payments tp
        LEFT JOIN teacher_order_payment_reversals r ON r.allocation_id = tp.id
        WHERE tp.teacher_order_id = NEW.id AND r.id IS NULL
    ) THEN
        RAISE EXCEPTION 'ORDER_HAS_PAYMENTS';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER g BEFORE UPDATE ON teacher_orders FOR EACH ROW EXECUTE FUNCTION guard_teacher_cancel();

CREATE FUNCTION guard_settlement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM 1 FROM commission_recoveries WHERE id = NEW.recovery_id FOR UPDATE;
    IF NEW.amount > (SELECT due FROM v_recoveries WHERE id = NEW.recovery_id) THEN
        RAISE EXCEPTION 'SETTLEMENT_EXCEEDS_DUE';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER g BEFORE INSERT ON recovery_settlements FOR EACH ROW EXECUTE FUNCTION guard_settlement();

-- Immutability triggers on posted financial & audit tables
CREATE TRIGGER final BEFORE UPDATE OR DELETE ON teacher_commissions FOR EACH ROW WHEN (OLD.status = 'CREDITED') EXECUTE FUNCTION immutable();

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'account_transactions',
        'teacher_order_payments',
        'teacher_order_payment_reversals',
        'student_order_payments',
        'teacher_order_items',
        'student_order_items',
        'student_deliveries',
        'student_cancellations',
        'student_cancellation_items',
        'student_refunds',
        'commission_reversals',
        'commission_recoveries',
        'recovery_settlements',
        'logs'
    ] LOOP
        EXECUTE format('CREATE TRIGGER no_change BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION immutable()', t);
    END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 4. Indexes
-- ----------------------------------------------------------------------------

CREATE INDEX idx_teacher_orders_teacher ON teacher_orders(teacher_id, created_at DESC);
CREATE INDEX idx_teacher_orders_status ON teacher_orders(status);
CREATE INDEX idx_teacher_order_items_order ON teacher_order_items(teacher_order_id);
CREATE INDEX idx_teacher_order_payments_order ON teacher_order_payments(teacher_order_id);
CREATE INDEX idx_teacher_order_payments_tx ON teacher_order_payments(account_transaction_id);
CREATE INDEX idx_account_tx_account ON account_transactions(account_id, occurred_at DESC);
CREATE INDEX idx_account_tx_type ON account_transactions(transaction_type);
CREATE INDEX idx_student_orders_teacher ON student_orders(teacher_id, created_at DESC);
CREATE INDEX idx_student_order_items_order ON student_order_items(student_order_id);
CREATE INDEX idx_student_order_payments_order ON student_order_payments(student_order_id);
CREATE INDEX idx_student_deliveries_item ON student_deliveries(student_order_item_id);
CREATE INDEX idx_teacher_commissions_teacher_status ON teacher_commissions(teacher_id, status);
CREATE INDEX idx_logs_created ON logs(created_at DESC);
CREATE INDEX idx_logs_teacher ON logs(teacher_id);
CREATE INDEX idx_logs_event ON logs(event_type);

-- ----------------------------------------------------------------------------
-- 5. Default Settings & Migration Tracking
-- ----------------------------------------------------------------------------

INSERT INTO settings(key, value, description) VALUES
    ('app_name', 'مكتبة كيان', 'Display name of the library'),
    ('currency', 'EGP', 'Default currency code')
ON CONFLICT (key) DO NOTHING;

INSERT INTO schema_migrations(version) VALUES
    ('001_baseline.sql'),
    ('002_safeguards.sql'),
    ('003_commission.sql'),
    ('004_stage2.sql'),
    ('005_cancellations.sql'),
    ('006_recovery.sql'),
    ('007_complete.sql'),
    ('008_business_refactor.sql'),
    ('009_refinement.sql')
ON CONFLICT (version) DO NOTHING;

COMMIT;
