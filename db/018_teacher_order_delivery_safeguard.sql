BEGIN;

-- The teacher-order workflow updates only delivered_quantity after an order is
-- posted. Preserve every other immutable order-line field and reject malformed
-- delivery counters before installing the restricted update trigger.
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM teacher_order_items
    WHERE delivered_quantity < 0 OR delivered_quantity > quantity
  ) THEN
    RAISE EXCEPTION 'TEACHER_ORDER_DELIVERY_COUNTER_INVALID';
  END IF;
END $$;

ALTER TABLE teacher_order_items
  ADD CONSTRAINT teacher_order_item_delivery_quantity_check
  CHECK (delivered_quantity >= 0 AND delivered_quantity <= quantity) NOT VALID;
ALTER TABLE teacher_order_items
  VALIDATE CONSTRAINT teacher_order_item_delivery_quantity_check;

CREATE OR REPLACE FUNCTION guard_teacher_order_item_delivery() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'POSTED_RECORD_IMMUTABLE';
  END IF;
  IF (to_jsonb(NEW) - 'delivered_quantity') IS DISTINCT FROM
     (to_jsonb(OLD) - 'delivered_quantity') THEN
    RAISE EXCEPTION 'POSTED_RECORD_IMMUTABLE';
  END IF;
  IF NEW.delivered_quantity <= OLD.delivered_quantity THEN
    RAISE EXCEPTION 'TEACHER_ORDER_DELIVERY_MUST_INCREASE';
  END IF;
  IF NEW.delivered_quantity > NEW.quantity THEN
    RAISE EXCEPTION 'TEACHER_ORDER_DELIVERY_EXCEEDS_ORDERED';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS no_change ON teacher_order_items;
CREATE TRIGGER no_change
  BEFORE UPDATE OR DELETE ON teacher_order_items
  FOR EACH ROW EXECUTE FUNCTION guard_teacher_order_item_delivery();

COMMIT;
