CREATE FUNCTION add_commission() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 INSERT INTO teacher_commissions(teacher_id,student_order_item_id,quantity,commission_per_copy,total_amount,status)
 SELECT teacher_id,NEW.id,NEW.quantity,NEW.teacher_commission_per_copy,NEW.quantity*NEW.teacher_commission_per_copy,'PENDING'
 FROM student_orders WHERE id=NEW.student_order_id;
 RETURN NEW; END $$;
CREATE TRIGGER commission AFTER INSERT ON student_order_items FOR EACH ROW EXECUTE FUNCTION add_commission();
