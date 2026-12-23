BEGIN;

-- Keep the teacher summary aligned with the net commission balance after reversals.
CREATE OR REPLACE VIEW v_teacher_summary AS
SELECT
  t.id AS teacher_id,
  (SELECT coalesce(sum(outstanding), 0) FROM v_teacher_order_debt d WHERE d.teacher_id = t.id) AS order_debt,
  (SELECT coalesce(sum(x.balance_effect), 0) FROM account_transactions x JOIN teacher_accounts a ON a.id = x.account_id WHERE a.teacher_id = t.id) AS cash_balance,
  (SELECT coalesce(sum(net), 0) FROM v_commissions c WHERE c.teacher_id = t.id AND c.status = 'PENDING') AS pending_commission,
  (SELECT coalesce(sum(vp.unallocated), 0) FROM v_teacher_payments vp WHERE vp.teacher_id = t.id) AS unallocated_payments,
  (SELECT coalesce(sum(net), 0) FROM v_commissions c WHERE c.teacher_id = t.id AND c.status = 'CREDITED') AS credited_commission,
  (SELECT coalesce(sum(vr.due), 0) FROM v_recoveries vr WHERE vr.teacher_id = t.id) AS recovery_due,
  (SELECT coalesce(sum(net), 0) FROM v_commissions c WHERE c.teacher_id = t.id AND c.status = 'CONFIRMED') AS confirmed_commission
FROM teachers t;

CREATE INDEX IF NOT EXISTS idx_teacher_orders_teacher_created
  ON teacher_orders(teacher_id, created_at, id);
CREATE INDEX IF NOT EXISTS idx_teacher_order_payments_order_allocated
  ON teacher_order_payments(teacher_order_id, allocated_at, id);
CREATE INDEX IF NOT EXISTS idx_account_transactions_account_occurred
  ON account_transactions(account_id, occurred_at, id);

COMMIT;
