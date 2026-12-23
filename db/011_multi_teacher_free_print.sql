BEGIN;

ALTER TABLE student_order_items ADD COLUMN IF NOT EXISTS teacher_id BIGINT;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attname='teacher_id'
    WHERE c.conrelid='public.student_order_items'::regclass
      AND c.confrelid='public.teachers'::regclass
      AND c.contype='f'
      AND a.attnum=ANY(c.conkey)
  ) THEN
    ALTER TABLE student_order_items
      ADD CONSTRAINT student_order_items_teacher_id_fkey FOREIGN KEY (teacher_id) REFERENCES teachers(id);
  END IF;
END $$;

-- Historical rows need a one-time owner backfill; keep the protection enabled
-- for normal application writes and restore it before committing this migration.
ALTER TABLE student_order_items DISABLE TRIGGER no_change;

UPDATE student_order_items s
SET teacher_id = coalesce(
  (SELECT c.teacher_id FROM teacher_commissions c WHERE c.student_order_item_id=s.id),
  (SELECT o.teacher_id FROM student_orders o WHERE o.id=s.student_order_id),
  b.owner_teacher_id
)
FROM books b
WHERE s.book_id = b.id AND s.teacher_id IS NULL;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM student_order_items WHERE teacher_id IS NULL) THEN
    RAISE EXCEPTION 'STUDENT_ORDER_ITEM_TEACHER_BACKFILL_FAILED';
  END IF;
END $$;

ALTER TABLE student_order_items ENABLE TRIGGER no_change;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname='student_order_items_teacher_check'
      AND conrelid='public.student_order_items'::regclass
  ) THEN
    ALTER TABLE student_order_items
      ADD CONSTRAINT student_order_items_teacher_check CHECK (teacher_id IS NOT NULL);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_student_order_items_teacher ON student_order_items(teacher_id);

CREATE OR REPLACE FUNCTION add_commission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO teacher_commissions(
    teacher_id, student_order_item_id, quantity, commission_per_copy, total_amount, status
  )
  SELECT
    coalesce(NEW.teacher_id, b.owner_teacher_id),
    NEW.id,
    NEW.quantity,
    NEW.teacher_commission_per_copy,
    NEW.quantity * NEW.teacher_commission_per_copy,
    'PENDING'
  FROM books b
  WHERE b.id = NEW.book_id
    AND coalesce(NEW.teacher_id, b.owner_teacher_id) IS NOT NULL;
  RETURN NEW;
END $$;

COMMIT;
