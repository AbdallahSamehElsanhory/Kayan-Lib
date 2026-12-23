BEGIN;

-- Migration 011 inferred historic item teachers from the book's current owner.
-- Prefer the commission's recorded teacher, then the order's legacy teacher,
-- and only then the current book owner, preserving existing accounting history.
ALTER TABLE student_order_items DISABLE TRIGGER no_change;

UPDATE student_order_items s
SET teacher_id = coalesce(
  (SELECT c.teacher_id FROM teacher_commissions c WHERE c.student_order_item_id = s.id),
  (SELECT o.teacher_id FROM student_orders o WHERE o.id = s.student_order_id),
  (SELECT b.owner_teacher_id FROM books b WHERE b.id = s.book_id)
)
WHERE s.teacher_id IS DISTINCT FROM coalesce(
  (SELECT c.teacher_id FROM teacher_commissions c WHERE c.student_order_item_id = s.id),
  (SELECT o.teacher_id FROM student_orders o WHERE o.id = s.student_order_id),
  (SELECT b.owner_teacher_id FROM books b WHERE b.id = s.book_id)
);

ALTER TABLE student_order_items ENABLE TRIGGER no_change;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM student_order_items WHERE teacher_id IS NULL) THEN
    RAISE EXCEPTION 'STUDENT_ORDER_ITEM_TEACHER_BACKFILL_FAILED';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM student_order_items s
    JOIN teacher_commissions c ON c.student_order_item_id = s.id
    WHERE s.teacher_id IS DISTINCT FROM c.teacher_id
  ) THEN
    RAISE EXCEPTION 'STUDENT_ORDER_ITEM_COMMISSION_TEACHER_MISMATCH';
  END IF;
END $$;

COMMIT;
