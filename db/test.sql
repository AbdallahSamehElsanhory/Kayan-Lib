BEGIN;
INSERT INTO teachers(name) VALUES('TEST');
INSERT INTO books(title) VALUES('TEST');
INSERT INTO teacher_accounts(teacher_id) VALUES(1);
INSERT INTO teacher_orders(teacher_id,status) SELECT 1,'RECORDED' FROM generate_series(1,3);
INSERT INTO teacher_order_items(teacher_order_id,book_id,quantity,unit_price) VALUES(1,1,1,500),(2,1,1,300),(3,1,1,800);
INSERT INTO account_transactions(account_id,transaction_type,amount,balance_effect) VALUES(1,'TEACHER_PAYMENT',1500,0),(1,'DEPOSIT',200,200);
INSERT INTO teacher_order_payments(teacher_order_id,account_transaction_id,amount) VALUES(1,1,500),(2,1,300),(3,1,700);
CREATE FUNCTION pg_temp.rejects(q text,m text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
 BEGIN EXECUTE q; EXCEPTION WHEN OTHERS THEN IF SQLERRM=m THEN RAISE NOTICE 'PASS %',m; RETURN; END IF; RAISE; END;
 RAISE EXCEPTION 'expected %',m; END $$;
DO $$ BEGIN ASSERT (SELECT order_debt=100 AND cash_balance=200 FROM v_teacher_summary WHERE teacher_id=1); RAISE NOTICE 'PASS debt=100 cash=200'; END $$;
SELECT pg_temp.rejects('INSERT INTO teacher_order_payments(teacher_order_id,account_transaction_id,amount) VALUES(3,1,1)','PAYMENT_EXCEEDS_AVAILABLE_AMOUNT');
SELECT pg_temp.rejects('INSERT INTO account_transactions(account_id,transaction_type,amount,balance_effect) VALUES(1,''WITHDRAWAL'',201,-201)','INSUFFICIENT_ACCOUNT_BALANCE');
SELECT pg_temp.rejects('DELETE FROM teacher_order_payments','POSTED_RECORD_IMMUTABLE');
ROLLBACK;
