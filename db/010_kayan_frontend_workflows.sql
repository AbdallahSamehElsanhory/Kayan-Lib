BEGIN;

ALTER TABLE books ADD COLUMN IF NOT EXISTS educational_stage TEXT;
ALTER TABLE books ADD COLUMN IF NOT EXISTS grade_year TEXT;
ALTER TABLE books ADD COLUMN IF NOT EXISTS booklet_kind TEXT NOT NULL DEFAULT 'EXTERNAL';

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='books_educational_stage_check') THEN
    ALTER TABLE books ADD CONSTRAINT books_educational_stage_check
      CHECK (educational_stage IS NULL OR educational_stage IN ('PRIMARY','PREPARATORY','SECONDARY'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='books_grade_year_check') THEN
    ALTER TABLE books ADD CONSTRAINT books_grade_year_check
      CHECK (grade_year IS NULL OR grade_year IN ('FIRST','SECOND','THIRD','FOURTH','FIFTH','SIXTH'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='books_primary_grade_check') THEN
    ALTER TABLE books ADD CONSTRAINT books_primary_grade_check
      CHECK (
        educational_stage IS NULL OR grade_year IS NULL OR
        (educational_stage='PRIMARY' AND grade_year IN ('FIRST','SECOND','THIRD','FOURTH','FIFTH','SIXTH')) OR
        (educational_stage IN ('PREPARATORY','SECONDARY') AND grade_year IN ('FIRST','SECOND','THIRD'))
      );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='books_booklet_kind_check') THEN
    ALTER TABLE books ADD CONSTRAINT books_booklet_kind_check
      CHECK (booklet_kind IN ('TEACHER_BOOKLET','EXTERNAL'));
  END IF;
END $$;

ALTER TABLE teacher_orders ADD COLUMN IF NOT EXISTS due_date DATE;
ALTER TABLE teacher_orders ADD COLUMN IF NOT EXISTS paid_amount NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE teacher_orders ADD COLUMN IF NOT EXISTS delivery_status TEXT NOT NULL DEFAULT 'REGISTERED';
ALTER TABLE teacher_orders ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'UNPAID';
ALTER TABLE teacher_orders ADD COLUMN IF NOT EXISTS invoice_number TEXT;
ALTER TABLE teacher_orders ADD COLUMN IF NOT EXISTS fulfillment_notes TEXT;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='teacher_orders_delivery_status_check') THEN
    ALTER TABLE teacher_orders ADD CONSTRAINT teacher_orders_delivery_status_check
      CHECK (delivery_status IN ('REGISTERED','PARTIAL','DELIVERED'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='teacher_orders_payment_status_check') THEN
    ALTER TABLE teacher_orders ADD CONSTRAINT teacher_orders_payment_status_check
      CHECK (payment_status IN ('UNPAID','PARTIAL','PAID'));
  END IF;
END $$;

UPDATE teacher_orders SET payment_status='UNPAID' WHERE payment_status IS NULL;
ALTER TABLE teacher_orders ALTER COLUMN payment_status SET NOT NULL;
ALTER TABLE teacher_orders ALTER COLUMN payment_status SET DEFAULT 'UNPAID';

ALTER TABLE teacher_order_items ADD COLUMN IF NOT EXISTS educational_stage TEXT;
ALTER TABLE teacher_order_items ADD COLUMN IF NOT EXISTS grade_year TEXT;
ALTER TABLE teacher_order_items ADD COLUMN IF NOT EXISTS booklet_name TEXT;
ALTER TABLE teacher_order_items ADD COLUMN IF NOT EXISTS delivered_quantity INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS free_print_requests (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  student_order_id BIGINT REFERENCES student_orders(id),
  description TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK(quantity>0),
  unit_price NUMERIC(12,2) NOT NULL DEFAULT 0,
  notes TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE student_orders ALTER COLUMN teacher_id DROP NOT NULL;

CREATE TABLE IF NOT EXISTS student_order_free_printing (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  student_order_id BIGINT NOT NULL REFERENCES student_orders(id),
  description TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK(quantity>0),
  unit_price NUMERIC(12,2) NOT NULL CHECK(unit_price>=0),
  delivered_quantity INTEGER NOT NULL DEFAULT 0 CHECK(delivered_quantity>=0),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS teacher_order_invoice_unique ON teacher_orders(invoice_number) WHERE invoice_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_books_stage_grade ON books(educational_stage, grade_year);
CREATE INDEX IF NOT EXISTS idx_books_owner_stage_grade ON books(owner_teacher_id, educational_stage, grade_year);
CREATE INDEX IF NOT EXISTS idx_teacher_orders_due_date ON teacher_orders(due_date);
CREATE INDEX IF NOT EXISTS idx_teacher_orders_invoice ON teacher_orders(invoice_number);

COMMIT;
