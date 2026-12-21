BEGIN;

-- Track applied migrations
CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Enhance users for staff management and instant session revocation
ALTER TABLE users ADD COLUMN IF NOT EXISTS display_name TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INT NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Backfill order numbers where missing
UPDATE teacher_orders SET order_number = 'TO-' || id WHERE order_number IS NULL;
UPDATE student_orders SET order_number = 'SO-' || id WHERE order_number IS NULL;

-- Teacher-book pricing agreement safeguards
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'teacher_books_teacher_book_unique') THEN
    ALTER TABLE teacher_books ADD CONSTRAINT teacher_books_teacher_book_unique UNIQUE (teacher_id, book_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'teacher_books_prices_nonneg') THEN
    ALTER TABLE teacher_books ADD CONSTRAINT teacher_books_prices_nonneg CHECK (
      library_price >= 0 AND student_sell_price >= 0 AND teacher_commission_per_copy >= 0
    );
  END IF;
END $$;

-- Allocation reversal table (compensating records, never deleting posted allocations)
CREATE TABLE IF NOT EXISTS teacher_order_payment_reversals (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  allocation_id BIGINT NOT NULL UNIQUE REFERENCES teacher_order_payments(id),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL CHECK (btrim(reason) <> ''),
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION guard_allocation_reversal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE a record;
BEGIN
  SELECT id, amount INTO a FROM teacher_order_payments WHERE id = NEW.allocation_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'ALLOCATION_NOT_FOUND'; END IF;
  IF NEW.amount <> a.amount THEN RAISE EXCEPTION 'REVERSAL_AMOUNT_MISMATCH'; END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS g ON teacher_order_payment_reversals;
CREATE TRIGGER g BEFORE INSERT ON teacher_order_payment_reversals FOR EACH ROW EXECUTE FUNCTION guard_allocation_reversal();

DROP TRIGGER IF EXISTS no_change ON teacher_order_payment_reversals;
CREATE TRIGGER no_change BEFORE UPDATE OR DELETE ON teacher_order_payment_reversals FOR EACH ROW EXECUTE FUNCTION immutable();

-- Prevent reversing the same DEPOSIT or WITHDRAWAL more than once
CREATE UNIQUE INDEX IF NOT EXISTS account_tx_unique_cash_reversal
  ON account_transactions(reverses_transaction_id)
  WHERE reverses_transaction_id IS NOT NULL AND transaction_type IN ('DEPOSIT', 'WITHDRAWAL');

-- Update guard_allocation to exclude reversed allocations
CREATE OR REPLACE FUNCTION guard_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p record; o record;
BEGIN
  SELECT x.amount, x.transaction_type, a.teacher_id INTO p
    FROM account_transactions x
    JOIN teacher_accounts a ON a.id = x.account_id
    WHERE x.id = NEW.account_transaction_id FOR UPDATE OF x;
  SELECT teacher_id, status INTO o FROM teacher_orders WHERE id = NEW.teacher_order_id FOR UPDATE;
  IF p.transaction_type <> 'TEACHER_PAYMENT' THEN RAISE EXCEPTION 'NOT_A_PAYMENT'; END IF;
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

-- Update guard_teacher_cancel so orders with only reversed allocations can be cancelled
CREATE OR REPLACE FUNCTION guard_teacher_cancel() RETURNS trigger LANGUAGE plpgsql AS $$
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

-- Immutable guard on logs (audit trail cannot be altered or deleted)
DROP TRIGGER IF EXISTS no_change ON logs;
CREATE TRIGGER no_change BEFORE UPDATE OR DELETE ON logs FOR EACH ROW EXECUTE FUNCTION immutable();

-- Views (preserving existing column names/order, appending new useful columns)
CREATE OR REPLACE VIEW v_teacher_order_debt AS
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

CREATE OR REPLACE VIEW v_teacher_orders AS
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

CREATE OR REPLACE VIEW v_teacher_payments AS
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

CREATE OR REPLACE VIEW v_student_orders AS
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

CREATE OR REPLACE VIEW v_commissions AS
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

CREATE OR REPLACE VIEW v_teacher_summary AS
SELECT
  t.id AS teacher_id,
  (SELECT coalesce(sum(outstanding), 0) FROM v_teacher_order_debt d WHERE d.teacher_id = t.id) AS order_debt,
  (SELECT coalesce(sum(x.balance_effect), 0) FROM account_transactions x JOIN teacher_accounts a ON a.id = x.account_id WHERE a.teacher_id = t.id) AS cash_balance,
  (SELECT coalesce(sum(net), 0) FROM v_commissions c WHERE c.teacher_id = t.id AND c.status = 'PENDING') AS pending_commission,
  (SELECT coalesce(sum(vp.unallocated), 0) FROM v_teacher_payments vp WHERE vp.teacher_id = t.id) AS unallocated_payments,
  (SELECT coalesce(sum(c.total_amount), 0) FROM teacher_commissions c WHERE c.teacher_id = t.id AND c.status = 'CREDITED') AS credited_commission,
  (SELECT coalesce(sum(vr.due), 0) FROM v_recoveries vr WHERE vr.teacher_id = t.id) AS recovery_due
FROM teachers t;

-- Performance indexes
CREATE INDEX IF NOT EXISTS idx_teacher_orders_teacher ON teacher_orders(teacher_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_teacher_orders_status ON teacher_orders(status);
CREATE INDEX IF NOT EXISTS idx_teacher_order_items_order ON teacher_order_items(teacher_order_id);
CREATE INDEX IF NOT EXISTS idx_teacher_order_payments_order ON teacher_order_payments(teacher_order_id);
CREATE INDEX IF NOT EXISTS idx_teacher_order_payments_tx ON teacher_order_payments(account_transaction_id);
CREATE INDEX IF NOT EXISTS idx_account_tx_account ON account_transactions(account_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_account_tx_type ON account_transactions(transaction_type);
CREATE INDEX IF NOT EXISTS idx_student_orders_teacher ON student_orders(teacher_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_student_order_items_order ON student_order_items(student_order_id);
CREATE INDEX IF NOT EXISTS idx_student_order_payments_order ON student_order_payments(student_order_id);
CREATE INDEX IF NOT EXISTS idx_student_deliveries_item ON student_deliveries(student_order_item_id);
CREATE INDEX IF NOT EXISTS idx_teacher_commissions_teacher_status ON teacher_commissions(teacher_id, status);
CREATE INDEX IF NOT EXISTS idx_logs_created ON logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_logs_teacher ON logs(teacher_id);
CREATE INDEX IF NOT EXISTS idx_logs_event ON logs(event_type);

-- Default safe settings (non-secret)
INSERT INTO settings(key, value, description) VALUES
  ('app_name', 'مكتبة كيان', 'Display name of the library'),
  ('currency', 'EGP', 'Default currency code')
ON CONFLICT (key) DO NOTHING;

COMMIT;
