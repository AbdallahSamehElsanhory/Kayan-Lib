BEGIN;
DO $$ DECLARE r record; BEGIN
 FOR r IN SELECT table_name t, column_name c FROM information_schema.columns WHERE table_schema='public' LOOP
  IF r.c='id' THEN EXECUTE format('ALTER TABLE %I ALTER id ADD GENERATED ALWAYS AS IDENTITY',r.t);
  ELSIF r.c IN('created_at','updated_at','occurred_at','allocated_at','paid_at') THEN EXECUTE format('ALTER TABLE %I ALTER %I SET DEFAULT now()',r.t,r.c);
  ELSIF r.c='is_active' THEN EXECUTE format('ALTER TABLE %I ALTER is_active SET DEFAULT true',r.t);
  END IF;
 END LOOP; END $$;
CREATE TABLE users(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, username text NOT NULL UNIQUE,
 password_hash text NOT NULL, role text NOT NULL CHECK(role IN('OWNER','STAFF')), is_active boolean NOT NULL DEFAULT true);
CREATE TABLE idempotency_keys(key text PRIMARY KEY, request_hash text NOT NULL, response jsonb, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE student_deliveries(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 student_order_item_id bigint NOT NULL REFERENCES student_order_items, quantity int NOT NULL CHECK(quantity>0),
 delivered_at timestamptz NOT NULL DEFAULT now(), delivered_by text, notes text);

ALTER TABLE teacher_accounts ADD UNIQUE(teacher_id);
ALTER TABLE teacher_commissions ADD UNIQUE(student_order_item_id), ADD CHECK(total_amount=quantity*commission_per_copy),
 ADD CHECK(status IN('PENDING','CREDITED','REVERSED')), ADD CHECK((status='CREDITED')=(credited_transaction_id IS NOT NULL));
ALTER TABLE teacher_order_items ADD CHECK(quantity>0), ADD CHECK(unit_price>=0);
ALTER TABLE student_order_items ADD CHECK(quantity>0), ADD CHECK(unit_sell_price>=0), ADD CHECK(teacher_commission_per_copy>=0);
ALTER TABLE teacher_order_payments ADD CHECK(amount>0);
ALTER TABLE student_order_payments ADD CHECK(amount>0);
ALTER TABLE account_transactions ADD CHECK(amount>0), ADD CHECK(
 (transaction_type IN('DEPOSIT','COMMISSION_CREDIT') AND balance_effect=amount) OR
 (transaction_type='WITHDRAWAL' AND balance_effect=-amount) OR
 (transaction_type='TEACHER_PAYMENT' AND balance_effect=0));

CREATE FUNCTION guard_ledger() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 PERFORM 1 FROM teacher_accounts WHERE id=NEW.account_id FOR UPDATE;
 IF NEW.balance_effect<0 AND (SELECT coalesce(sum(balance_effect),0) FROM account_transactions WHERE account_id=NEW.account_id)+NEW.balance_effect<0
 THEN RAISE EXCEPTION 'INSUFFICIENT_ACCOUNT_BALANCE'; END IF;
 RETURN NEW; END $$;
CREATE TRIGGER t BEFORE INSERT ON account_transactions FOR EACH ROW EXECUTE FUNCTION guard_ledger();

CREATE FUNCTION guard_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p record; o record; BEGIN
 SELECT x.amount,x.transaction_type,a.teacher_id INTO p FROM account_transactions x JOIN teacher_accounts a ON a.id=x.account_id
  WHERE x.id=NEW.account_transaction_id FOR UPDATE OF x;
 SELECT teacher_id,status INTO o FROM teacher_orders WHERE id=NEW.teacher_order_id FOR UPDATE;
 IF p.transaction_type<>'TEACHER_PAYMENT' THEN RAISE EXCEPTION 'NOT_A_PAYMENT'; END IF;
 IF p.teacher_id<>o.teacher_id THEN RAISE EXCEPTION 'ORDER_TEACHER_MISMATCH'; END IF;
 IF o.status='CANCELLED' THEN RAISE EXCEPTION 'ORDER_CANCELLED'; END IF;
 IF NEW.amount+(SELECT coalesce(sum(amount),0) FROM teacher_order_payments WHERE account_transaction_id=NEW.account_transaction_id)>p.amount
  THEN RAISE EXCEPTION 'PAYMENT_EXCEEDS_AVAILABLE_AMOUNT'; END IF;
 IF NEW.amount+(SELECT coalesce(sum(amount),0) FROM teacher_order_payments WHERE teacher_order_id=NEW.teacher_order_id)
  >(SELECT coalesce(sum(quantity*unit_price),0) FROM teacher_order_items WHERE teacher_order_id=NEW.teacher_order_id)
  THEN RAISE EXCEPTION 'ALLOCATION_EXCEEDS_ORDER_OUTSTANDING'; END IF;
 RETURN NEW; END $$;
CREATE TRIGGER t BEFORE INSERT ON teacher_order_payments FOR EACH ROW EXECUTE FUNCTION guard_allocation();

CREATE FUNCTION guard_student_payment() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 PERFORM 1 FROM student_orders WHERE id=NEW.student_order_id FOR UPDATE;
 IF NEW.amount+(SELECT coalesce(sum(amount),0) FROM student_order_payments WHERE student_order_id=NEW.student_order_id)
  >(SELECT coalesce(sum(quantity*unit_sell_price),0) FROM student_order_items WHERE student_order_id=NEW.student_order_id)
 THEN RAISE EXCEPTION 'OVERPAYMENT'; END IF; RETURN NEW; END $$;
CREATE TRIGGER t BEFORE INSERT ON student_order_payments FOR EACH ROW EXECUTE FUNCTION guard_student_payment();

CREATE FUNCTION immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'POSTED_RECORD_IMMUTABLE'; END $$;
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['account_transactions','teacher_order_payments','student_order_payments','teacher_order_items','student_order_items','student_deliveries'] LOOP
 EXECUTE format('CREATE TRIGGER no_change BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION immutable()',t); END LOOP; END $$;

CREATE VIEW v_teacher_order_debt AS SELECT o.id order_id,o.teacher_id,i.total,coalesce(p.paid,0) paid,i.total-coalesce(p.paid,0) outstanding
 FROM teacher_orders o
 JOIN (SELECT teacher_order_id,sum(quantity*unit_price) total FROM teacher_order_items GROUP BY 1) i ON i.teacher_order_id=o.id
 LEFT JOIN (SELECT teacher_order_id,sum(amount) paid FROM teacher_order_payments GROUP BY 1) p ON p.teacher_order_id=o.id
 WHERE o.status<>'CANCELLED';
CREATE VIEW v_teacher_summary AS SELECT t.id teacher_id,
 (SELECT coalesce(sum(outstanding),0) FROM v_teacher_order_debt d WHERE d.teacher_id=t.id) order_debt,
 (SELECT coalesce(sum(x.balance_effect),0) FROM account_transactions x JOIN teacher_accounts a ON a.id=x.account_id WHERE a.teacher_id=t.id) cash_balance,
 (SELECT coalesce(sum(total_amount),0) FROM teacher_commissions c WHERE c.teacher_id=t.id AND status='PENDING') pending_commission
 FROM teachers t;
COMMIT;
