BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Remove unnecessary book metadata (book_code, author, publisher, edition, isbn)
-- ----------------------------------------------------------------------------
DROP VIEW IF EXISTS v_teacher_summary;
DROP VIEW IF EXISTS v_commissions;

DROP INDEX IF EXISTS books_book_code_unique;

ALTER TABLE books
  DROP COLUMN IF EXISTS book_code,
  DROP COLUMN IF EXISTS author,
  DROP COLUMN IF EXISTS publisher,
  DROP COLUMN IF EXISTS edition,
  DROP COLUMN IF EXISTS isbn;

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
  c.notes,
  c.confirmed_at,
  c.confirmed_by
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
  (SELECT coalesce(sum(vr.due), 0) FROM v_recoveries vr WHERE vr.teacher_id = t.id) AS recovery_due,
  (SELECT coalesce(sum(net), 0) FROM v_commissions c WHERE c.teacher_id = t.id AND c.status = 'CONFIRMED') AS confirmed_commission
FROM teachers t;

-- ----------------------------------------------------------------------------
-- 2. Support settling teacher order debt from teacher's available cash balance
-- ----------------------------------------------------------------------------
ALTER TABLE account_transactions DROP CONSTRAINT IF EXISTS account_transactions_check;
ALTER TABLE account_transactions ADD CONSTRAINT account_transactions_check CHECK (
  (transaction_type IN ('DEPOSIT', 'COMMISSION_CREDIT') AND balance_effect = amount) OR
  (transaction_type IN ('WITHDRAWAL', 'COMMISSION_REVERSAL', 'DEBT_SETTLEMENT') AND balance_effect = -amount) OR
  (transaction_type = 'TEACHER_PAYMENT' AND balance_effect = 0)
);

CREATE OR REPLACE FUNCTION guard_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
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

COMMIT;
