BEGIN;

ALTER TABLE teacher_orders ADD COLUMN IF NOT EXISTS telegram_notification_attempted_at TIMESTAMPTZ;
ALTER TABLE teacher_orders ADD COLUMN IF NOT EXISTS telegram_notification_sent_at TIMESTAMPTZ;
ALTER TABLE teacher_orders ADD COLUMN IF NOT EXISTS telegram_notification_error TEXT;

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
  END AS payment_status,
  o.invoice_number,
  o.due_date,
  o.delivery_status,
  o.fulfillment_notes,
  o.telegram_notification_attempted_at,
  o.telegram_notification_sent_at,
  o.telegram_notification_error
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

COMMIT;
