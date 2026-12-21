BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Books Ownership, Metadata & Fixed Pricing
-- ----------------------------------------------------------------------------
ALTER TABLE books ADD COLUMN IF NOT EXISTS book_code TEXT;
ALTER TABLE books ADD COLUMN IF NOT EXISTS publisher TEXT;
ALTER TABLE books ADD COLUMN IF NOT EXISTS owner_teacher_id BIGINT REFERENCES teachers(id);
ALTER TABLE books ADD COLUMN IF NOT EXISTS selling_price NUMERIC(12,2);
ALTER TABLE books ADD COLUMN IF NOT EXISTS library_price NUMERIC(12,2);
ALTER TABLE books ADD COLUMN IF NOT EXISTS teacher_commission NUMERIC(12,2);

-- Safe backfill of book_code for any existing rows without one
UPDATE books
SET book_code = CASE
  WHEN isbn IS NOT NULL AND btrim(isbn) <> '' THEN btrim(isbn)
  ELSE 'BK-' || id
END
WHERE book_code IS NULL OR btrim(book_code) = '';

-- Deduplicate any colliding backfilled book_codes safely
WITH dups AS (
  SELECT id, book_code, row_number() OVER (PARTITION BY lower(book_code) ORDER BY id) AS rn
  FROM books
  WHERE book_code IS NOT NULL
)
UPDATE books b
SET book_code = b.book_code || '-' || b.id
FROM dups d
WHERE b.id = d.id AND d.rn > 1;

-- Safe backfill of owner_teacher_id and prices ONLY when a book has exactly 1 teacher_books entry
WITH single_tb AS (
  SELECT book_id,
         min(teacher_id) AS teacher_id,
         min(library_price) AS library_price,
         min(student_sell_price) AS selling_price,
         min(teacher_commission_per_copy) AS teacher_commission
  FROM teacher_books
  GROUP BY book_id
  HAVING count(*) = 1
)
UPDATE books b
SET owner_teacher_id = s.teacher_id,
    library_price = COALESCE(b.library_price, s.library_price),
    selling_price = COALESCE(b.selling_price, s.selling_price),
    teacher_commission = COALESCE(b.teacher_commission, s.teacher_commission)
FROM single_tb s
WHERE b.id = s.book_id AND b.owner_teacher_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS books_book_code_unique ON books (lower(book_code));
CREATE INDEX IF NOT EXISTS idx_books_owner_teacher ON books(owner_teacher_id);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'books_prices_nonneg') THEN
    ALTER TABLE books ADD CONSTRAINT books_prices_nonneg CHECK (
      (selling_price IS NULL OR selling_price >= 0) AND
      (library_price IS NULL OR library_price >= 0) AND
      (teacher_commission IS NULL OR teacher_commission >= 0)
    );
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Users: Support TEACHER role linked to teachers(id)
-- ----------------------------------------------------------------------------
ALTER TABLE users ADD COLUMN IF NOT EXISTS teacher_id BIGINT REFERENCES teachers(id);
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('OWNER', 'STAFF', 'TEACHER'));

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_teacher_role_link') THEN
    ALTER TABLE users ADD CONSTRAINT users_teacher_role_link CHECK (
      (role = 'TEACHER' AND teacher_id IS NOT NULL) OR (role <> 'TEACHER')
    );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_users_teacher_id ON users(teacher_id);

-- ----------------------------------------------------------------------------
-- 3. Payment Method Standardization (CASH, VODAFONE_CASH, INSTA_PAY, FAWRY, OTHER)
-- ----------------------------------------------------------------------------
ALTER TABLE student_refunds ADD COLUMN IF NOT EXISTS payment_method TEXT;

UPDATE account_transactions
SET payment_method = 'OTHER'
WHERE payment_method IS NOT NULL
  AND payment_method NOT IN ('CASH', 'VODAFONE_CASH', 'INSTA_PAY', 'FAWRY', 'OTHER');

UPDATE student_order_payments
SET payment_method = 'OTHER'
WHERE payment_method IS NOT NULL
  AND payment_method NOT IN ('CASH', 'VODAFONE_CASH', 'INSTA_PAY', 'FAWRY', 'OTHER');

UPDATE student_refunds
SET payment_method = 'OTHER'
WHERE payment_method IS NOT NULL
  AND payment_method NOT IN ('CASH', 'VODAFONE_CASH', 'INSTA_PAY', 'FAWRY', 'OTHER');

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'account_tx_payment_method_chk') THEN
    ALTER TABLE account_transactions ADD CONSTRAINT account_tx_payment_method_chk
      CHECK (payment_method IS NULL OR payment_method IN ('CASH', 'VODAFONE_CASH', 'INSTA_PAY', 'FAWRY', 'OTHER'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'student_pay_method_chk') THEN
    ALTER TABLE student_order_payments ADD CONSTRAINT student_pay_method_chk
      CHECK (payment_method IS NULL OR payment_method IN ('CASH', 'VODAFONE_CASH', 'INSTA_PAY', 'FAWRY', 'OTHER'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'student_refund_method_chk') THEN
    ALTER TABLE student_refunds ADD CONSTRAINT student_refund_method_chk
      CHECK (payment_method IS NULL OR payment_method IN ('CASH', 'VODAFONE_CASH', 'INSTA_PAY', 'FAWRY', 'OTHER'));
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 4. Commission Confirmation & Undistributed Balance
-- ----------------------------------------------------------------------------
ALTER TABLE teacher_commissions ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ;
ALTER TABLE teacher_commissions ADD COLUMN IF NOT EXISTS confirmed_by TEXT;

ALTER TABLE teacher_commissions DROP CONSTRAINT IF EXISTS teacher_commissions_status_check;
ALTER TABLE teacher_commissions ADD CONSTRAINT teacher_commissions_status_check
  CHECK (status IN ('PENDING', 'CONFIRMED', 'CREDITED', 'REVERSED'));

-- Update reverse_commission so both PENDING and CONFIRMED become REVERSED when fully cancelled
CREATE OR REPLACE FUNCTION reverse_commission() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c record; amt numeric(12,2); take numeric(12,2):=0; acc bigint; tx bigint; rev bigint;
BEGIN
  SELECT * INTO c FROM teacher_commissions WHERE student_order_item_id = NEW.student_order_item_id FOR UPDATE;
  amt := NEW.quantity * c.commission_per_copy;
  IF coalesce(amt, 0) = 0 THEN RETURN NEW; END IF;
  IF c.status = 'CREDITED' THEN
    SELECT account_id INTO acc FROM account_transactions WHERE id = c.credited_transaction_id;
    PERFORM 1 FROM teacher_accounts WHERE id = acc FOR UPDATE;
    SELECT least(amt, greatest(coalesce(sum(balance_effect), 0), 0)) INTO take
      FROM account_transactions WHERE account_id = acc;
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

-- ----------------------------------------------------------------------------
-- 5. Updated Views (including confirmed_commission / undistributed balance)
-- ----------------------------------------------------------------------------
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
  b.book_code,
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

COMMIT;
