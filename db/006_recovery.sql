BEGIN;
CREATE TABLE commission_recoveries(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, reversal_id bigint NOT NULL UNIQUE REFERENCES commission_reversals,
 teacher_id bigint NOT NULL REFERENCES teachers, amount numeric(12,2) NOT NULL CHECK(amount>0), created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE recovery_settlements(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, recovery_id bigint NOT NULL REFERENCES commission_recoveries,
 amount numeric(12,2) NOT NULL CHECK(amount>0), account_transaction_id bigint REFERENCES account_transactions, created_by text, created_at timestamptz NOT NULL DEFAULT now());
CREATE VIEW v_recoveries AS SELECT r.id,r.teacher_id,t.name teacher,r.amount,r.amount-coalesce((SELECT sum(amount) FROM recovery_settlements WHERE recovery_id=r.id),0) due
 FROM commission_recoveries r JOIN teachers t ON t.id=r.teacher_id;
CREATE FUNCTION guard_settlement() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 PERFORM 1 FROM commission_recoveries WHERE id=NEW.recovery_id FOR UPDATE;
 IF NEW.amount>(SELECT due FROM v_recoveries WHERE id=NEW.recovery_id) THEN RAISE EXCEPTION 'SETTLEMENT_EXCEEDS_DUE'; END IF;
 RETURN NEW; END $$;
CREATE TRIGGER g BEFORE INSERT ON recovery_settlements FOR EACH ROW EXECUTE FUNCTION guard_settlement();
CREATE TRIGGER no_change BEFORE UPDATE OR DELETE ON commission_recoveries FOR EACH ROW EXECUTE FUNCTION immutable();
CREATE TRIGGER no_change BEFORE UPDATE OR DELETE ON recovery_settlements FOR EACH ROW EXECUTE FUNCTION immutable();

-- Takes back what the cash account holds; the rest becomes a tracked recovery, so the balance never goes negative.
CREATE OR REPLACE FUNCTION reverse_commission() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE c record; amt numeric(12,2); take numeric(12,2):=0; acc bigint; tx bigint; rev bigint; BEGIN
 SELECT * INTO c FROM teacher_commissions WHERE student_order_item_id=NEW.student_order_item_id FOR UPDATE;
 amt := NEW.quantity*c.commission_per_copy;
 IF coalesce(amt,0)=0 THEN RETURN NEW; END IF;
 IF c.status='CREDITED' THEN
  SELECT account_id INTO acc FROM account_transactions WHERE id=c.credited_transaction_id;
  PERFORM 1 FROM teacher_accounts WHERE id=acc FOR UPDATE;
  SELECT least(amt,greatest(coalesce(sum(balance_effect),0),0)) INTO take FROM account_transactions WHERE account_id=acc;
  IF take>0 THEN INSERT INTO account_transactions(account_id,transaction_type,amount,balance_effect,reverses_transaction_id,notes)
   VALUES(acc,'COMMISSION_REVERSAL',take,-take,c.credited_transaction_id,'cancellation '||NEW.cancellation_id) RETURNING id INTO tx; END IF;
 END IF;
 INSERT INTO commission_reversals(commission_id,cancellation_item_id,amount,account_transaction_id) VALUES(c.id,NEW.id,amt,tx) RETURNING id INTO rev;
 IF c.status='CREDITED' AND amt>take THEN INSERT INTO commission_recoveries(reversal_id,teacher_id,amount) VALUES(rev,c.teacher_id,amt-take); END IF;
 IF c.status='PENDING' AND (SELECT sum(amount) FROM commission_reversals WHERE commission_id=c.id)=c.total_amount
  THEN UPDATE teacher_commissions SET status='REVERSED' WHERE id=c.id; END IF;
 RETURN NEW; END $$;
COMMIT;
