BEGIN;

CREATE TABLE IF NOT EXISTS student_free_print_cancellations (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cancellation_id BIGINT NOT NULL REFERENCES student_cancellations(id),
  free_printing_item_id BIGINT NOT NULL REFERENCES student_order_free_printing(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (cancellation_id, free_printing_item_id)
);

CREATE TABLE IF NOT EXISTS student_free_print_deliveries (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  student_order_free_printing_id BIGINT NOT NULL REFERENCES student_order_free_printing(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  delivered_at DATE NOT NULL DEFAULT CURRENT_DATE,
  delivered_by TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION guard_free_print_cancellation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  item student_order_free_printing%ROWTYPE;
  cancellation_order_id BIGINT;
  delivered INTEGER;
  cancelled INTEGER;
BEGIN
  SELECT * INTO item FROM student_order_free_printing WHERE id = NEW.free_printing_item_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'FREE_PRINT_ITEM_NOT_FOUND'; END IF;
  SELECT student_order_id INTO cancellation_order_id FROM student_cancellations WHERE id = NEW.cancellation_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'CANCELLATION_NOT_FOUND'; END IF;
  IF cancellation_order_id IS DISTINCT FROM item.student_order_id THEN
    RAISE EXCEPTION 'ITEM_ORDER_MISMATCH';
  END IF;
  SELECT coalesce(sum(d.quantity), 0) INTO delivered
    FROM student_free_print_deliveries d WHERE d.student_order_free_printing_id = item.id;
  SELECT coalesce(sum(c.quantity), 0) INTO cancelled
    FROM student_free_print_cancellations c WHERE c.free_printing_item_id = item.id;
  IF delivered + cancelled + NEW.quantity > item.quantity THEN
    RAISE EXCEPTION 'QUANTITY_NOT_AVAILABLE';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION guard_free_print_delivery() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  item student_order_free_printing%ROWTYPE;
  delivered INTEGER;
  cancelled INTEGER;
BEGIN
  SELECT * INTO item FROM student_order_free_printing WHERE id = NEW.student_order_free_printing_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'FREE_PRINT_ITEM_NOT_FOUND'; END IF;
  SELECT coalesce(sum(d.quantity), 0) INTO delivered
    FROM student_free_print_deliveries d WHERE d.student_order_free_printing_id = item.id;
  SELECT coalesce(sum(c.quantity), 0) INTO cancelled
    FROM student_free_print_cancellations c WHERE c.free_printing_item_id = item.id;
  IF delivered + cancelled + NEW.quantity > item.quantity THEN
    RAISE EXCEPTION 'DELIVERY_EXCEEDS_REMAINING';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS guard_free_print_cancellation_trigger ON student_free_print_cancellations;
CREATE TRIGGER guard_free_print_cancellation_trigger
  BEFORE INSERT ON student_free_print_cancellations
  FOR EACH ROW EXECUTE FUNCTION guard_free_print_cancellation();

DROP TRIGGER IF EXISTS guard_free_print_delivery_trigger ON student_free_print_deliveries;
CREATE TRIGGER guard_free_print_delivery_trigger
  BEFORE INSERT ON student_free_print_deliveries
  FOR EACH ROW EXECUTE FUNCTION guard_free_print_delivery();

CREATE INDEX IF NOT EXISTS idx_student_free_print_order ON student_order_free_printing(student_order_id);
CREATE INDEX IF NOT EXISTS idx_student_free_print_cancellations_item ON student_free_print_cancellations(free_printing_item_id);
CREATE INDEX IF NOT EXISTS idx_student_free_print_deliveries_item ON student_free_print_deliveries(student_order_free_printing_id);

CREATE OR REPLACE VIEW v_student_orders AS
SELECT
  o.id,
  o.teacher_id,
  coalesce(teacher_names.names, CASE WHEN EXISTS (SELECT 1 FROM student_order_free_printing fp WHERE fp.student_order_id=o.id) THEN 'طباعة حرة' END) AS teacher,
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
LEFT JOIN LATERAL (
  SELECT string_agg(DISTINCT t.name, ', ' ORDER BY t.name) AS names
  FROM student_order_items soi
  JOIN teachers t ON t.id = soi.teacher_id
  WHERE soi.student_order_id = o.id
) teacher_names ON true
CROSS JOIN LATERAL (
  SELECT
    coalesce((SELECT sum((s.quantity - c.q) * s.unit_sell_price)
              FROM student_order_items s
              CROSS JOIN LATERAL (SELECT coalesce(sum(sci.quantity), 0) AS q FROM student_cancellation_items sci WHERE sci.student_order_item_id=s.id) c
              WHERE s.student_order_id=o.id), 0)
      + coalesce((SELECT sum((fp.quantity - fc.q) * fp.unit_price)
                  FROM student_order_free_printing fp
                  CROSS JOIN LATERAL (SELECT coalesce(sum(fc_item.quantity), 0) AS q FROM student_free_print_cancellations fc_item WHERE fc_item.free_printing_item_id=fp.id) fc
                  WHERE fp.student_order_id=o.id), 0) AS total,
    coalesce((SELECT sum(quantity) FROM student_order_items WHERE student_order_id=o.id), 0)
      + coalesce((SELECT sum(quantity) FROM student_order_free_printing WHERE student_order_id=o.id), 0) AS ordered,
    (coalesce((SELECT sum(sci.quantity) FROM student_cancellation_items sci JOIN student_order_items soi ON soi.id=sci.student_order_item_id WHERE soi.student_order_id=o.id), 0)
      + coalesce((SELECT sum(fc.quantity) FROM student_free_print_cancellations fc JOIN student_order_free_printing fp ON fp.id=fc.free_printing_item_id WHERE fp.student_order_id=o.id), 0))::numeric AS cancelled
) i
CROSS JOIN LATERAL (SELECT coalesce(sum(amount), 0) AS paid FROM student_order_payments WHERE student_order_id=o.id) p
CROSS JOIN LATERAL (SELECT coalesce(sum(amount), 0) AS refunded FROM student_refunds WHERE student_order_id=o.id) r
CROSS JOIN LATERAL (
    SELECT coalesce((SELECT sum(sd.quantity) FROM student_deliveries sd JOIN student_order_items soi ON soi.id=sd.student_order_item_id WHERE soi.student_order_id=o.id), 0)
      + coalesce((SELECT sum(fd.quantity) FROM student_free_print_deliveries fd JOIN student_order_free_printing fp ON fp.id=fd.student_order_free_printing_id WHERE fp.student_order_id=o.id), 0) AS delivered
) d;

COMMIT;
