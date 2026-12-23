import { AppError, id, positive, text, optText, optDate, ownerOnly, paymentMethod, need, one, log } from './services.js';

const lock = async (c, table, v) => {
  const row = await one(c, `SELECT * FROM ${table} WHERE id=$1 FOR UPDATE`, [id(v)]);
  if (!row) throw new AppError('ORDER_NOT_FOUND', 404);
  return row;
};

// Cancels everything not yet delivered. The database reverses the matching commission.
export async function cancelStudentOrder(c, b, user, role) {
  ownerOnly(role);
  const o = await lock(c, 'student_orders', b.orderId);
  const reason = text(b.reason, 'REASON_REQUIRED', 500);
  const x = await one(c,
    'INSERT INTO student_cancellations(student_order_id, reason, created_by) VALUES($1, $2, $3) RETURNING id',
    [o.id, reason, user]
  );
  const done = await c.query(
    `INSERT INTO student_cancellation_items(cancellation_id, student_order_item_id, quantity)
     SELECT $1, i.id, i.quantity - d.n
     FROM student_order_items i
     CROSS JOIN LATERAL (
       SELECT coalesce((SELECT sum(quantity) FROM student_deliveries WHERE student_order_item_id=i.id), 0)
            + coalesce((SELECT sum(quantity) FROM student_cancellation_items WHERE student_order_item_id=i.id), 0) AS n
     ) d
     WHERE i.student_order_id=$2 AND i.quantity > d.n
     ORDER BY i.id`,
    [x.id, o.id]
  );
  const freeDone = await c.query(
    `INSERT INTO student_free_print_cancellations(cancellation_id, free_printing_item_id, quantity)
     SELECT $1, fp.id, fp.quantity - d.n
     FROM student_order_free_printing fp
     CROSS JOIN LATERAL (
       SELECT coalesce((SELECT sum(quantity) FROM student_free_print_deliveries WHERE student_order_free_printing_id=fp.id), 0)
            + coalesce((SELECT sum(quantity) FROM student_free_print_cancellations WHERE free_printing_item_id=fp.id), 0) AS n
     ) d
     WHERE fp.student_order_id=$2 AND fp.quantity > d.n
     ORDER BY fp.id
     ON CONFLICT (cancellation_id, free_printing_item_id) DO NOTHING`,
    [x.id, o.id]
  );
  need(done.rowCount + freeDone.rowCount > 0, 'NOTHING_TO_CANCEL');
  await log(c, user, 'STUDENT_ORDER_CANCELLED', 'student_order', o.id, o.teacher_id,
    { reason, cancellationId: x.id }, `إلغاء النسخ غير المسلّمة من طلب الطالب SO-${o.id}`);
  return one(c, 'SELECT * FROM v_student_orders WHERE id=$1', [o.id]);
}

export async function refundStudent(c, b, user, role) {
  ownerOnly(role);
  const o = await lock(c, 'student_orders', b.orderId);
  const amount = positive(b.amount);
  const refDate = optDate(b.date);
  const method = paymentMethod(b.paymentMethod ?? b.method) ?? 'CASH';
  await c.query(
    'INSERT INTO student_refunds(student_order_id, amount, refunded_at, payment_method, notes, created_by) VALUES($1, $2, coalesce($3::date, now()), $4, $5, $6)',
    [o.id, amount, refDate, method, optText(b.notes, 500), user]
  );
  await log(c, user, 'STUDENT_REFUND', 'student_order', o.id, o.teacher_id,
    { amount, method }, `رد مبلغ ${amount} للطالب (SO-${o.id})`);
  return one(c, 'SELECT * FROM v_student_orders WHERE id=$1', [o.id]);
}

export async function cancelTeacherOrder(c, b, user, role) {
  ownerOnly(role);
  const o = await lock(c, 'teacher_orders', b.orderId);
  const reason = text(b.reason, 'REASON_REQUIRED', 500);
  await c.query(`UPDATE teacher_orders SET status='CANCELLED', updated_at=now() WHERE id=$1`, [o.id]);
  await log(c, user, 'TEACHER_ORDER_CANCELLED', 'teacher_order', o.id, o.teacher_id,
    { reason }, `إلغاء طلب المدرس TO-${o.id}`);
  return { orderId: o.id, status: 'CANCELLED' };
}
