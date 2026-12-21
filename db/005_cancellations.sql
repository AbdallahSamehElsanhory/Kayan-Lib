BEGIN;
CREATE TABLE student_cancellations(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, student_order_id bigint NOT NULL REFERENCES student_orders,
 reason text NOT NULL CHECK(btrim(reason)<>''), created_by text, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE student_cancellation_items(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, cancellation_id bigint NOT NULL REFERENCES student_cancellations,
 student_order_item_id bigint NOT NULL REFERENCES student_order_items, quantity int NOT NULL CHECK(quantity>0));
CREATE TABLE student_refunds(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, student_order_id bigint NOT NULL REFERENCES student_orders,
 amount numeric(12,2) NOT NULL CHECK(amount>0), refunded_at timestamptz NOT NULL DEFAULT now(), notes text, created_by text);
CREATE TABLE commission_reversals(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, commission_id bigint NOT NULL REFERENCES teacher_commissions,
 cancellation_item_id bigint NOT NULL UNIQUE REFERENCES student_cancellation_items, amount numeric(12,2) NOT NULL CHECK(amount>0),
 account_transaction_id bigint REFERENCES account_transactions);
ALTER TABLE account_transactions DROP CONSTRAINT account_transactions_check, ADD CONSTRAINT account_transactions_check CHECK(
 (transaction_type IN('DEPOSIT','COMMISSION_CREDIT') AND balance_effect=amount) OR
 (transaction_type IN('WITHDRAWAL','COMMISSION_REVERSAL') AND balance_effect=-amount) OR
 (transaction_type='TEACHER_PAYMENT' AND balance_effect=0));

DROP VIEW v_student_orders;
CREATE VIEW v_student_orders AS SELECT o.id,o.teacher_id,t.name teacher,o.student_name,o.created_at,i.total,p.paid,r.refunded,
 greatest(i.total-p.paid+r.refunded,0) outstanding, greatest(p.paid-r.refunded-i.total,0) refund_due, i.ordered,d.delivered,i.cancelled
 FROM student_orders o JOIN teachers t ON t.id=o.teacher_id
 CROSS JOIN LATERAL (SELECT coalesce(sum((s.quantity-c.q)*s.unit_sell_price),0) total,coalesce(sum(s.quantity),0) ordered,coalesce(sum(c.q),0) cancelled
   FROM student_order_items s CROSS JOIN LATERAL (SELECT coalesce(sum(quantity),0) q FROM student_cancellation_items WHERE student_order_item_id=s.id) c WHERE s.student_order_id=o.id) i
 CROSS JOIN LATERAL (SELECT coalesce(sum(amount),0) paid FROM student_order_payments WHERE student_order_id=o.id) p
 CROSS JOIN LATERAL (SELECT coalesce(sum(amount),0) refunded FROM student_refunds WHERE student_order_id=o.id) r
 CROSS JOIN LATERAL (SELECT coalesce(sum(x.quantity),0) delivered FROM student_deliveries x JOIN student_order_items s ON s.id=x.student_order_item_id WHERE s.student_order_id=o.id) d;

CREATE OR REPLACE FUNCTION guard_student_payment() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 PERFORM 1 FROM student_orders WHERE id=NEW.student_order_id FOR UPDATE;
 IF NEW.amount>(SELECT outstanding FROM v_student_orders WHERE id=NEW.student_order_id) THEN RAISE EXCEPTION 'OVERPAYMENT'; END IF;
 RETURN NEW; END $$;
CREATE FUNCTION guard_refund() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 PERFORM 1 FROM student_orders WHERE id=NEW.student_order_id FOR UPDATE;
 IF NEW.amount>(SELECT refund_due FROM v_student_orders WHERE id=NEW.student_order_id) THEN RAISE EXCEPTION 'REFUND_EXCEEDS_DUE'; END IF;
 RETURN NEW; END $$;
CREATE TRIGGER g BEFORE INSERT ON student_refunds FOR EACH ROW EXECUTE FUNCTION guard_refund();

-- One guard for deliveries and cancellations: together they never exceed the ordered quantity.
CREATE OR REPLACE FUNCTION guard_delivery() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE i record; BEGIN
 SELECT * INTO i FROM student_order_items WHERE id=NEW.student_order_item_id;
 PERFORM 1 FROM student_orders WHERE id=i.student_order_id FOR UPDATE;
 IF TG_TABLE_NAME='student_cancellation_items' THEN
  IF (SELECT student_order_id FROM student_cancellations WHERE id=NEW.cancellation_id)<>i.student_order_id THEN RAISE EXCEPTION 'ITEM_ORDER_MISMATCH'; END IF;
 END IF;
 IF NEW.quantity+(SELECT coalesce(sum(quantity),0) FROM student_deliveries WHERE student_order_item_id=i.id)
   +(SELECT coalesce(sum(quantity),0) FROM student_cancellation_items WHERE student_order_item_id=i.id)>i.quantity
 THEN RAISE EXCEPTION 'QUANTITY_NOT_AVAILABLE'; END IF;
 RETURN NEW; END $$;
CREATE TRIGGER g BEFORE INSERT ON student_cancellation_items FOR EACH ROW EXECUTE FUNCTION guard_delivery();

CREATE FUNCTION reverse_commission() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE c record; amt numeric(12,2); tx bigint; BEGIN
 SELECT * INTO c FROM teacher_commissions WHERE student_order_item_id=NEW.student_order_item_id FOR UPDATE;
 amt := NEW.quantity*c.commission_per_copy;
 IF coalesce(amt,0)=0 THEN RETURN NEW; END IF;
 IF c.status='CREDITED' THEN
  INSERT INTO account_transactions(account_id,transaction_type,amount,balance_effect,reverses_transaction_id,notes)
  SELECT account_id,'COMMISSION_REVERSAL',amt,-amt,id,'cancellation '||NEW.cancellation_id FROM account_transactions WHERE id=c.credited_transaction_id RETURNING id INTO tx;
 END IF;
 INSERT INTO commission_reversals(commission_id,cancellation_item_id,amount,account_transaction_id) VALUES(c.id,NEW.id,amt,tx);
 IF c.status='PENDING' AND (SELECT sum(amount) FROM commission_reversals WHERE commission_id=c.id)=c.total_amount
  THEN UPDATE teacher_commissions SET status='REVERSED' WHERE id=c.id; END IF;
 RETURN NEW; END $$;
CREATE TRIGGER r AFTER INSERT ON student_cancellation_items FOR EACH ROW EXECUTE FUNCTION reverse_commission();

CREATE VIEW v_commissions AS SELECT c.id,c.teacher_id,c.status,c.total_amount-coalesce((SELECT sum(amount) FROM commission_reversals WHERE commission_id=c.id),0) net FROM teacher_commissions c;
CREATE OR REPLACE VIEW v_teacher_summary AS SELECT t.id teacher_id,
 (SELECT coalesce(sum(outstanding),0) FROM v_teacher_order_debt d WHERE d.teacher_id=t.id) order_debt,
 (SELECT coalesce(sum(x.balance_effect),0) FROM account_transactions x JOIN teacher_accounts a ON a.id=x.account_id WHERE a.teacher_id=t.id) cash_balance,
 (SELECT coalesce(sum(net),0) FROM v_commissions c WHERE c.teacher_id=t.id AND status='PENDING') pending_commission FROM teachers t;

CREATE FUNCTION guard_teacher_cancel() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF OLD.status='CANCELLED' THEN RAISE EXCEPTION 'ORDER_CANCELLED'; END IF;
 IF NEW.status='CANCELLED' AND EXISTS(SELECT 1 FROM teacher_order_payments WHERE teacher_order_id=NEW.id) THEN RAISE EXCEPTION 'ORDER_HAS_PAYMENTS'; END IF;
 RETURN NEW; END $$;
CREATE TRIGGER g BEFORE UPDATE ON teacher_orders FOR EACH ROW EXECUTE FUNCTION guard_teacher_cancel();
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['student_cancellations','student_cancellation_items','student_refunds','commission_reversals'] LOOP
 EXECUTE format('CREATE TRIGGER no_change BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION immutable()',t); END LOOP; END $$;
COMMIT;
