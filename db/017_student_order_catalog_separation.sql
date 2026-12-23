BEGIN;

ALTER TABLE student_order_items
  ADD COLUMN IF NOT EXISTS item_type TEXT,
  ADD COLUMN IF NOT EXISTS educational_stage TEXT,
  ADD COLUMN IF NOT EXISTS grade_year TEXT,
  ADD COLUMN IF NOT EXISTS subject_name TEXT;

-- Recover legacy teacher booklets that received the EXTERNAL default during import.
-- Only reclassify when the owner and the sole teacher_books agreement agree.
UPDATE books b
SET booklet_kind='TEACHER_BOOKLET'
WHERE b.booklet_kind='EXTERNAL'
  AND b.owner_teacher_id IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM teacher_books tb
    WHERE tb.book_id=b.id AND tb.teacher_id=b.owner_teacher_id
  )
  AND NOT EXISTS (
    SELECT 1 FROM teacher_books tb
    WHERE tb.book_id=b.id AND tb.teacher_id<>b.owner_teacher_id
  );

-- Restore grade only from explicit grade markers in the legacy title; do not guess.
UPDATE books
SET educational_stage='SECONDARY', grade_year='THIRD'
WHERE booklet_kind='TEACHER_BOOKLET' AND educational_stage IS NULL AND grade_year IS NULL
  AND title ~* '(الثالث[[:space:]]+الثانوي|3[[:space:]]*ث)';
UPDATE books
SET educational_stage='SECONDARY', grade_year='SECOND'
WHERE booklet_kind='TEACHER_BOOKLET' AND educational_stage IS NULL AND grade_year IS NULL
  AND title ~* '(الثاني[[:space:]]+الثانوي|2[[:space:]]*ث)';
UPDATE books
SET educational_stage='SECONDARY', grade_year='FIRST'
WHERE booklet_kind='TEACHER_BOOKLET' AND educational_stage IS NULL AND grade_year IS NULL
  AND title ~* '(الأول[[:space:]]+الثانوي|الاول[[:space:]]+الثانوي|1[[:space:]]*ث)';

ALTER TABLE student_order_items DISABLE TRIGGER no_change;
UPDATE student_order_items soi
SET item_type=CASE WHEN b.booklet_kind='TEACHER_BOOKLET' THEN 'TEACHER_BOOKLET' ELSE 'EXTERNAL_BOOK' END,
    educational_stage=b.educational_stage,
    grade_year=b.grade_year,
    subject_name=b.subject_name
FROM books b
WHERE soi.book_id=b.id AND soi.item_type IS NULL;
ALTER TABLE student_order_items ENABLE TRIGGER no_change;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM student_order_items WHERE item_type IS NULL) THEN
    RAISE EXCEPTION 'STUDENT_ORDER_ITEM_TYPE_BACKFILL_FAILED';
  END IF;
END $$;
ALTER TABLE student_order_items ALTER COLUMN item_type SET NOT NULL;
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname='student_order_items_item_type_check'
      AND conrelid='public.student_order_items'::regclass
  ) THEN
    ALTER TABLE student_order_items ADD CONSTRAINT student_order_items_item_type_check
      CHECK (item_type IN ('EXTERNAL_BOOK','TEACHER_BOOKLET'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_books_student_external_catalog
  ON books(educational_stage, grade_year, subject_name, title)
  WHERE is_active AND booklet_kind='EXTERNAL' AND owner_teacher_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_books_student_booklet_catalog
  ON books(owner_teacher_id, educational_stage, grade_year, title)
  WHERE is_active AND booklet_kind='TEACHER_BOOKLET';
CREATE INDEX IF NOT EXISTS idx_student_order_items_item_type
  ON student_order_items(student_order_id, item_type, id);

CREATE OR REPLACE FUNCTION add_commission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.item_type='TEACHER_BOOKLET' AND NEW.teacher_id IS NOT NULL THEN
    INSERT INTO teacher_commissions(
      teacher_id, student_order_item_id, quantity, commission_per_copy, total_amount, status
    ) VALUES (
      NEW.teacher_id, NEW.id, NEW.quantity, NEW.teacher_commission_per_copy,
      NEW.quantity * NEW.teacher_commission_per_copy, 'PENDING'
    );
  END IF;
  RETURN NEW;
END $$;

COMMIT;
