BEGIN;

-- Keep external pricing separate from teacher booklet prices. Existing selling_price
-- values are intentionally not copied into either new orientation column.
ALTER TABLE books ADD COLUMN IF NOT EXISTS external_portrait_price NUMERIC(12,2);
ALTER TABLE books ADD COLUMN IF NOT EXISTS external_landscape_price NUMERIC(12,2);
ALTER TABLE books ADD COLUMN IF NOT EXISTS subject_name TEXT;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='books_external_prices_nonneg') THEN
    ALTER TABLE books ADD CONSTRAINT books_external_prices_nonneg CHECK (
      (external_portrait_price IS NULL OR external_portrait_price >= 0) AND
      (external_landscape_price IS NULL OR external_landscape_price >= 0)
    );
  END IF;
END $$;

-- Preserve the chosen orientation on each order line; existing rows remain NULL.
ALTER TABLE student_order_items ADD COLUMN IF NOT EXISTS orientation TEXT;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='student_order_items_orientation_check') THEN
    ALTER TABLE student_order_items ADD CONSTRAINT student_order_items_orientation_check
      CHECK (orientation IS NULL OR orientation IN ('PORTRAIT', 'LANDSCAPE'));
  END IF;
END $$;

-- External items do not belong to teachers. Existing records stay untouched.
ALTER TABLE student_order_items DROP CONSTRAINT IF EXISTS student_order_items_teacher_check;
ALTER TABLE student_orders ADD COLUMN IF NOT EXISTS guardian_phone TEXT;

-- Descriptions are optional; price and quantity remain recorded independently.
ALTER TABLE student_order_free_printing ALTER COLUMN description DROP NOT NULL;

-- Free-print price stays unset until explicitly configured by the owner.
INSERT INTO settings(key, value, description)
VALUES ('free_print_unit_price', '', 'Independent free-print price per sheet; blank means not configured')
ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION add_commission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- A commission is created only for an explicitly teacher-owned booklet line.
  -- External-book lines have teacher_id NULL even if legacy metadata has an owner.
  IF NEW.teacher_id IS NOT NULL THEN
    INSERT INTO teacher_commissions(
      teacher_id, student_order_item_id, quantity, commission_per_copy, total_amount, status
    ) VALUES (
      NEW.teacher_id,
      NEW.id,
      NEW.quantity,
      NEW.teacher_commission_per_copy,
      NEW.quantity * NEW.teacher_commission_per_copy,
      'PENDING'
    );
  END IF;
  RETURN NEW;
END $$;

COMMIT;
