CREATE FUNCTION guard_delivery() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE q int; BEGIN
 SELECT quantity INTO q FROM student_order_items WHERE id=NEW.student_order_item_id FOR UPDATE;
 IF NEW.quantity+(SELECT coalesce(sum(quantity),0) FROM student_deliveries WHERE student_order_item_id=NEW.student_order_item_id)>q
 THEN RAISE EXCEPTION 'DELIVERY_EXCEEDS_ORDERED'; END IF; RETURN NEW; END $$;
CREATE TRIGGER g BEFORE INSERT ON student_deliveries FOR EACH ROW EXECUTE FUNCTION guard_delivery();
CREATE TRIGGER final BEFORE UPDATE OR DELETE ON teacher_commissions FOR EACH ROW WHEN (OLD.status='CREDITED') EXECUTE FUNCTION immutable();
CREATE VIEW v_student_orders AS SELECT o.id,o.teacher_id,t.name teacher,o.student_name,o.created_at,i.total,p.paid,i.total-p.paid outstanding,i.ordered,d.delivered
 FROM student_orders o JOIN teachers t ON t.id=o.teacher_id
 CROSS JOIN LATERAL (SELECT coalesce(sum(quantity*unit_sell_price),0) total,coalesce(sum(quantity),0) ordered FROM student_order_items WHERE student_order_id=o.id) i
 CROSS JOIN LATERAL (SELECT coalesce(sum(amount),0) paid FROM student_order_payments WHERE student_order_id=o.id) p
 CROSS JOIN LATERAL (SELECT coalesce(sum(x.quantity),0) delivered FROM student_deliveries x JOIN student_order_items s ON s.id=x.student_order_item_id WHERE s.student_order_id=o.id) d;
