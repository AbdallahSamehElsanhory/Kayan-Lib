import { AppError, id, positive, text, optText, optDate, qty, ownerOnly, staffOrOwner, paymentMethod, toPiasters, fromPiasters, need, one, log, pageParams } from './services.js';

const lockOrder = async (c, v) => {
  const row = await one(c, 'SELECT * FROM student_orders WHERE id=$1 FOR UPDATE', [id(v)]);
  if (!row) throw new AppError('ORDER_NOT_FOUND', 404);
  return row;
};

export async function listStudentOrders(db, query, user) {
  if (user?.role === 'TEACHER') throw new AppError('FORBIDDEN', 403);
  const conds = [];
  const params = [];
  if (query.get('teacherId')) { params.push(id(query.get('teacherId'))); conds.push(`teacher_id = $${params.length}`); }
  if (query.get('paymentStatus')) { params.push(query.get('paymentStatus')); conds.push(`payment_status = $${params.length}`); }
  if (query.get('deliveryStatus')) { params.push(query.get('deliveryStatus')); conds.push(`delivery_status = $${params.length}`); }
  if (query.get('fromDate')) { params.push(optDate(query.get('fromDate'))); conds.push(`created_at >= $${params.length}::date`); }
  if (query.get('toDate')) { params.push(optDate(query.get('toDate'))); conds.push(`created_at < ($${params.length}::date + 1)`); }
  const search = query.get('search')?.trim();
  if (search) {
    params.push(`%${search}%`);
    conds.push(`(student_name ILIKE $${params.length} OR coalesce(student_phone,'') ILIKE $${params.length} OR coalesce(order_number,'') ILIKE $${params.length} OR teacher ILIKE $${params.length})`);
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const { page, pageSize, offset } = pageParams(query, 50, 200);
  const total = Number((await one(db, `SELECT count(*) AS c FROM v_student_orders ${where}`, params)).c);
  params.push(pageSize, offset);
  const rows = (await db.query(
    `SELECT * FROM v_student_orders ${where} ORDER BY id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  )).rows;
  return { rows, meta: { page, pageSize, total } };
}

export async function getStudentOrderDetail(db, orderId, user) {
  if (user?.role === 'TEACHER') throw new AppError('FORBIDDEN', 403);
  const oid = id(orderId);
  const o = await one(db, 'SELECT * FROM v_student_orders WHERE id=$1', [oid]);
  if (!o) throw new AppError('ORDER_NOT_FOUND', 404);
  const commCols = user?.role === 'OWNER'
    ? ', c.id AS commission_id, c.status AS commission_status, c.total_amount AS commission_total'
    : '';
  const items = (await db.query(
    `SELECT s.id, s.student_order_id, s.book_id, s.quantity, s.unit_sell_price, s.item_notes, s.created_at,
            b.title AS book_title,
            coalesce((SELECT sum(quantity) FROM student_deliveries WHERE student_order_item_id = s.id), 0) AS delivered,
            coalesce((SELECT sum(quantity) FROM student_cancellation_items WHERE student_order_item_id = s.id), 0) AS cancelled,
            s.quantity
              - coalesce((SELECT sum(quantity) FROM student_deliveries WHERE student_order_item_id = s.id), 0)
              - coalesce((SELECT sum(quantity) FROM student_cancellation_items WHERE student_order_item_id = s.id), 0) AS remaining
            ${commCols}
     FROM student_order_items s
     JOIN books b ON b.id = s.book_id
     LEFT JOIN teacher_commissions c ON c.student_order_item_id = s.id
     WHERE s.student_order_id = $1 ORDER BY s.id`,
    [oid]
  )).rows;
  const payments = (await db.query(
    'SELECT * FROM student_order_payments WHERE student_order_id = $1 ORDER BY id',
    [oid]
  )).rows;
  const deliveries = (await db.query(
    `SELECT d.*, b.title AS book_title
     FROM student_deliveries d
     JOIN student_order_items s ON s.id = d.student_order_item_id
     JOIN books b ON b.id = s.book_id
     WHERE s.student_order_id = $1 ORDER BY d.id`,
    [oid]
  )).rows;
  const cancellations = (await db.query(
    `SELECT sc.*, json_agg(json_build_object('item_id', sci.student_order_item_id, 'quantity', sci.quantity)) AS items
     FROM student_cancellations sc
     LEFT JOIN student_cancellation_items sci ON sci.cancellation_id = sc.id
     WHERE sc.student_order_id = $1
     GROUP BY sc.id ORDER BY sc.id`,
    [oid]
  )).rows;
  const refunds = (await db.query(
    'SELECT * FROM student_refunds WHERE student_order_id = $1 ORDER BY id',
    [oid]
  )).rows;
  return { ...o, items, payments, deliveries, cancellations, refunds };
}

export async function createStudentOrder(c, b, user, role) {
  staffOrOwner(role);
  const teacherId = id(b.teacherId);
  need(await one(c, 'SELECT 1 FROM teachers WHERE id=$1 AND is_active FOR SHARE', [teacherId]), 'TEACHER_UNAVAILABLE');
  need(Array.isArray(b.items) && b.items.length > 0, 'ITEMS_REQUIRED');
  const orderDate = optDate(b.orderDate ?? b.date);
  const o = await one(c,
    `INSERT INTO student_orders(teacher_id, student_name, student_phone, status, notes, created_by, created_at)
     VALUES($1, $2, $3, 'RECORDED', $4, $5, coalesce($6::date, now())) RETURNING id`,
    [teacherId, text(b.studentName), optText(b.studentPhone, 40), optText(b.notes, 1000), user, orderDate]
  );
  await c.query(`UPDATE student_orders SET order_number='SO-'||id WHERE id=$1`, [o.id]);

  for (const i of b.items) {
    const bookId = id(i.bookId);
    const book = await one(c,
      'SELECT id, owner_teacher_id, selling_price, teacher_commission, is_active FROM books WHERE id=$1',
      [bookId]
    );
    need(book && book.is_active, 'BOOK_UNAVAILABLE', 422);
    need(String(book.owner_teacher_id) === String(teacherId), 'BOOK_NOT_OWNED_BY_TEACHER', 422);
    need(book.selling_price !== null && book.teacher_commission !== null, 'BOOK_PRICING_MISSING', 422);
    // Server always derives unit_sell_price and teacher_commission_per_copy from stored book record
    await c.query(
      `INSERT INTO student_order_items(student_order_id, book_id, quantity, unit_sell_price, teacher_commission_per_copy, item_notes)
       VALUES($1, $2, $3, $4, $5, $6)`,
      [o.id, bookId, qty(i.quantity), book.selling_price, book.teacher_commission, optText(i.notes, 300)]
    );
  }
  await log(c, user, 'STUDENT_ORDER_CREATED', 'student_order', o.id, teacherId, { studentName: b.studentName }, `إنشاء طلب طالب SO-${o.id}`);
  return one(c, 'SELECT * FROM v_student_orders WHERE id=$1', [o.id]);
}

export async function updateStudentOrder(c, orderId, b, user, role) {
  staffOrOwner(role);
  const o = await lockOrder(c, orderId);
  const studentName = b.studentName !== undefined ? text(b.studentName) : o.student_name;
  const studentPhone = b.studentPhone !== undefined ? optText(b.studentPhone, 40) : o.student_phone;
  const notes = b.notes !== undefined ? optText(b.notes, 1000) : o.notes;
  await c.query(
    'UPDATE student_orders SET student_name=$2, student_phone=$3, notes=$4, updated_at=now() WHERE id=$1',
    [o.id, studentName, studentPhone, notes]
  );
  await log(c, user, 'STUDENT_ORDER_UPDATED', 'student_order', o.id, o.teacher_id, { studentName }, `تحديث بيانات طلب طالب SO-${o.id}`);
  return one(c, 'SELECT * FROM v_student_orders WHERE id=$1', [o.id]);
}

// Unified atomic operation: "تم الاستلام" (Receive + Pay + Confirm Commissions)
export async function receiveStudentOrder(c, b, user, role) {
  staffOrOwner(role);
  const o = await lockOrder(c, b.orderId);
  const method = paymentMethod(b.paymentMethod ?? b.method, true);
  const opDate = optDate(b.date);
  const ref = optText(b.reference, 100);
  const note = optText(b.notes, 500);

  const summary = await one(c, 'SELECT * FROM v_student_orders WHERE id=$1', [o.id]);
  const items = (await c.query(
    `SELECT i.id,
            i.quantity
              - coalesce((SELECT sum(quantity) FROM student_deliveries WHERE student_order_item_id=i.id), 0)
              - coalesce((SELECT sum(quantity) FROM student_cancellation_items WHERE student_order_item_id=i.id), 0) AS left
     FROM student_order_items i WHERE student_order_id=$1 ORDER BY i.id FOR UPDATE`,
    [o.id]
  )).rows;

  const remainingItems = items.filter(i => Number(i.left) > 0);
  const outstandingNum = Number(summary.outstanding);

  if (outstandingNum <= 0 && remainingItems.length === 0) {
    throw new AppError('ORDER_ALREADY_RECEIVED', 409);
  }

  let paymentId = null;
  if (outstandingNum > 0) {
    const p = await one(c,
      `INSERT INTO student_order_payments(student_order_id, amount, paid_at, payment_method, reference_number, notes, received_by)
       VALUES($1, $2, coalesce($3::date, now()), $4, $5, $6, $7) RETURNING id`,
      [o.id, summary.outstanding, opDate, method, ref, note ?? 'تم الاستلام والتحصيل', user]
    );
    paymentId = p.id;
  }

  for (const it of remainingItems) {
    await c.query(
      'INSERT INTO student_deliveries(student_order_item_id, quantity, delivered_at, delivered_by, notes) VALUES($1, $2, coalesce($3::date, now()), $4, $5)',
      [it.id, Number(it.left), opDate, user, note ?? 'تم الاستلام']
    );
  }

  // Confirm all PENDING teacher commissions for this order (moves into confirmed/undistributed balance)
  const confirmed = await c.query(
    `UPDATE teacher_commissions tc
     SET status = 'CONFIRMED', confirmed_at = now(), confirmed_by = $2
     FROM student_order_items si
     WHERE tc.student_order_item_id = si.id
       AND si.student_order_id = $1
       AND tc.status = 'PENDING'
     RETURNING tc.id, tc.total_amount`,
    [o.id, user]
  );

  await log(c, user, 'STUDENT_ORDER_RECEIVED', 'student_order', o.id, o.teacher_id,
    { paymentId, amount: summary.outstanding, method, deliveredItems: remainingItems.length, confirmedCommissions: confirmed.rowCount },
    `تم استلام وسداد طلب الطالب SO-${o.id}`);

  return one(c, 'SELECT * FROM v_student_orders WHERE id=$1', [o.id]);
}

export async function payStudent(c, b, user, role) {
  staffOrOwner(role);
  const o = await lockOrder(c, b.orderId);
  const amount = positive(b.amount);
  const payDate = optDate(b.paymentDate ?? b.date);
  const method = paymentMethod(b.method ?? b.paymentMethod) ?? 'CASH';
  const p = await one(c,
    `INSERT INTO student_order_payments(student_order_id, amount, paid_at, payment_method, reference_number, notes, received_by)
     VALUES($1, $2, coalesce($3::date, now()), $4, $5, $6, $7) RETURNING id, amount, payment_method, paid_at`,
    [o.id, amount, payDate, method, optText(b.reference, 100), optText(b.notes, 500), user]
  );
  await log(c, user, 'STUDENT_PAYMENT', 'student_order', o.id, o.teacher_id, { amount, paymentId: p.id, method }, `تحصيل دفعة طالب بقيمة ${amount}`);
  return { orderId: o.id, paymentId: p.id, amount: p.amount, payment_method: p.payment_method };
}

export async function deliver(c, b, user, role) {
  staffOrOwner(role);
  const o = await lockOrder(c, b.orderId);
  const delDate = optDate(b.deliveryDate ?? b.date);
  const note = optText(b.notes, 500);
  const items = (await c.query(
    `SELECT i.id,
            i.quantity
              - coalesce((SELECT sum(quantity) FROM student_deliveries WHERE student_order_item_id=i.id), 0)
              - coalesce((SELECT sum(quantity) FROM student_cancellation_items WHERE student_order_item_id=i.id), 0) AS left
     FROM student_order_items i WHERE student_order_id=$1 ORDER BY i.id FOR UPDATE`,
    [o.id]
  )).rows;

  let list;
  if (Array.isArray(b.items) && b.items.length > 0) {
    list = b.items.map(it => [id(it.studentOrderItemId ?? it.itemId), qty(it.quantityDelivered ?? it.quantity)]);
  } else if (b.itemId) {
    list = [[id(b.itemId), qty(b.quantity)]];
  } else {
    list = items.filter(i => Number(i.left) > 0).map(i => [i.id, Number(i.left)]);
  }

  need(list.length > 0 && list.every(([x]) => items.some(i => i.id === x)), 'NOTHING_TO_DELIVER');
  for (const [item, n] of list) {
    await c.query(
      'INSERT INTO student_deliveries(student_order_item_id, quantity, delivered_at, delivered_by, notes) VALUES($1, $2, coalesce($3::date, now()), $4, $5)',
      [item, n, delDate, user, note]
    );
  }
  await log(c, user, 'STUDENT_DELIVERY', 'student_order', o.id, o.teacher_id, { list }, `تسليم طلب طالب SO-${o.id}`);
  return { orderId: o.id, delivered: list };
}

// ------------------------------------------------------------
// Cash Account (Deposits, Withdrawals, Reversals)
// ------------------------------------------------------------
export async function getTeacherAccountSummary(db, teacherId, user) {
  const tid = id(teacherId);
  if (user?.role === 'TEACHER' && String(user.teacher_id) !== tid) {
    throw new AppError('FORBIDDEN', 403);
  }
  need(await one(db, 'SELECT 1 FROM teachers WHERE id=$1', [tid]), 'TEACHER_NOT_FOUND', 404);
  const agg = await one(db,
    `SELECT
       coalesce(sum(x.balance_effect), 0) AS cash_balance,
       coalesce(sum(CASE WHEN x.transaction_type='DEPOSIT' THEN x.amount ELSE 0 END), 0) AS total_deposits,
       coalesce(sum(CASE WHEN x.transaction_type='WITHDRAWAL' THEN x.amount ELSE 0 END), 0) AS total_withdrawals,
       coalesce(sum(CASE WHEN x.transaction_type='COMMISSION_CREDIT' THEN x.amount ELSE 0 END), 0) AS total_commission_credits,
       coalesce(sum(CASE WHEN x.transaction_type='COMMISSION_REVERSAL' THEN x.amount ELSE 0 END), 0) AS total_commission_reversals,
       max(x.occurred_at) AS last_transaction_at
     FROM account_transactions x
     JOIN teacher_accounts a ON a.id = x.account_id
     WHERE a.teacher_id = $1 AND x.transaction_type <> 'TEACHER_PAYMENT'`,
    [tid]
  );
  return { teacherId: tid, ...agg };
}

async function postCash(c, teacher, type, amount, sign, b, user, reversesId = null) {
  await c.query('INSERT INTO teacher_accounts(teacher_id) VALUES($1) ON CONFLICT DO NOTHING', [teacher]);
  const method = paymentMethod(b.method ?? b.paymentMethod) ?? (type === 'COMMISSION_CREDIT' ? null : 'CASH');
  const x = await one(c,
    `INSERT INTO account_transactions(account_id, transaction_type, amount, balance_effect, occurred_at, payment_method, reference_number, notes, created_by, reverses_transaction_id)
     SELECT id, $2, $3::numeric, $3::numeric * $4::int, coalesce($5::date, now()), $6, $7, $8, $9, $10
     FROM teacher_accounts WHERE teacher_id=$1
     RETURNING id, amount, transaction_type, balance_effect, payment_method, occurred_at`,
    [teacher, type, amount, sign, optDate(b.date), method, optText(b.reference, 100), optText(b.notes, 1000), user, reversesId]
  );
  await log(c, user, reversesId ? `${type}_REVERSAL` : type, 'account_transaction', x.id, teacher,
    { amount, reversesTransactionId: reversesId, method },
    reversesId ? `عكس حركة نقدية #${reversesId}` : `${type === 'DEPOSIT' ? 'إيداع' : type === 'WITHDRAWAL' ? 'سحب' : 'إضافة عمولة'} بقيمة ${amount}`);
  return x;
}

const cash = (type, sign) => async (c, b, user, role) => {
  staffOrOwner(role);
  const tid = id(b.teacherId);
  need(await one(c, 'SELECT 1 FROM teachers WHERE id=$1', [tid]), 'TEACHER_NOT_FOUND', 404);
  return postCash(c, tid, type, positive(b.amount), sign, b, user);
};

export const deposit = cash('DEPOSIT', 1);
export const withdraw = cash('WITHDRAWAL', -1);

export async function reverseAccountTransaction(c, txId, b, user, role) {
  ownerOnly(role);
  const tid = id(txId);
  const reason = text(b.reason, 'REASON_REQUIRED', 500);
  const orig = await one(c,
    `SELECT x.*, a.teacher_id FROM account_transactions x
     JOIN teacher_accounts a ON a.id = x.account_id
     WHERE x.id = $1 FOR UPDATE OF x`,
    [tid]
  );
  if (!orig) throw new AppError('TRANSACTION_NOT_FOUND', 404);
  need(['DEPOSIT', 'WITHDRAWAL'].includes(orig.transaction_type), 'TRANSACTION_NOT_REVERSIBLE', 409);
  const existingRev = await one(c,
    `SELECT id FROM account_transactions WHERE reverses_transaction_id=$1 AND transaction_type IN ('DEPOSIT','WITHDRAWAL')`,
    [tid]
  );
  if (existingRev) throw new AppError('TRANSACTION_ALREADY_REVERSED', 409);
  const newType = orig.transaction_type === 'DEPOSIT' ? 'WITHDRAWAL' : 'DEPOSIT';
  const newSign = orig.transaction_type === 'DEPOSIT' ? -1 : 1;
  return postCash(c, orig.teacher_id, newType, orig.amount, newSign, { notes: `عكس الحركة #${tid}: ${reason}`, date: b.date, method: orig.payment_method }, user, tid);
}

// ------------------------------------------------------------
// Commissions (List, Detail, Credit, Bulk Credit)
// ------------------------------------------------------------
export async function listCommissions(db, query, user) {
  const conds = [];
  const params = [];
  if (user?.role === 'TEACHER') {
    params.push(id(user.teacher_id));
    conds.push(`teacher_id = $${params.length}`);
  } else if (query.get('teacherId')) {
    params.push(id(query.get('teacherId')));
    conds.push(`teacher_id = $${params.length}`);
  }
  if (query.get('status')) { params.push(query.get('status')); conds.push(`status = $${params.length}`); }
  if (query.get('studentOrderId')) { params.push(id(query.get('studentOrderId'))); conds.push(`student_order_id = $${params.length}`); }
  if (query.get('fromDate')) { params.push(optDate(query.get('fromDate'))); conds.push(`created_at >= $${params.length}::date`); }
  if (query.get('toDate')) { params.push(optDate(query.get('toDate'))); conds.push(`created_at < ($${params.length}::date + 1)`); }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const { page, pageSize, offset } = pageParams(query, 50, 200);
  const total = Number((await one(db, `SELECT count(*) AS c FROM v_commissions ${where}`, params)).c);
  params.push(pageSize, offset);
  const rows = (await db.query(
    `SELECT id, teacher_id, status, net AS total_amount, net, teacher_name AS teacher, teacher_name,
            student_order_id, student_order_number, student_order_item_id, student_name,
            book_id, book_title, quantity, commission_per_copy, total_amount AS gross_amount,
            reversed_amount, credited_transaction_id, created_at, confirmed_at, confirmed_by, credited_at, notes
     FROM v_commissions ${where}
     ORDER BY id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  )).rows;
  return { rows, meta: { page, pageSize, total } };
}

export async function getCommissionDetail(db, commId, user) {
  const row = await one(db,
    `SELECT id, teacher_id, status, net AS total_amount, net, teacher_name,
            student_order_id, student_order_number, student_order_item_id, student_name,
            book_id, book_title, quantity, commission_per_copy, total_amount AS gross_amount,
            reversed_amount, credited_transaction_id, created_at, confirmed_at, confirmed_by, credited_at, notes
     FROM v_commissions WHERE id=$1`,
    [id(commId)]
  );
  if (!row) throw new AppError('COMMISSION_NOT_FOUND', 404);
  if (user?.role === 'TEACHER' && String(row.teacher_id) !== String(user.teacher_id)) {
    throw new AppError('FORBIDDEN', 403);
  }
  const reversals = (await db.query('SELECT * FROM commission_reversals WHERE commission_id=$1 ORDER BY id', [row.id])).rows;
  return { ...row, reversals };
}

export async function creditCommission(c, b, user, role) {
  ownerOnly(role);
  const m = await one(c, 'SELECT * FROM teacher_commissions WHERE id=$1 FOR UPDATE', [id(b.commissionId)]);
  if (!m) throw new AppError('COMMISSION_NOT_FOUND', 404);
  if (!['PENDING', 'CONFIRMED'].includes(m.status)) throw new AppError('COMMISSION_ALREADY_CREDITED', 409);
  const { net } = await one(c, 'SELECT net FROM v_commissions WHERE id=$1', [m.id]);
  need(Number(net) > 0, 'COMMISSION_NOT_CREDITABLE', 409);
  const x = await postCash(c, m.teacher_id, 'COMMISSION_CREDIT', net, 1, { date: b.creditDate ?? b.date, notes: b.notes ?? `إضافة عمولة #${m.id}` }, user);
  await c.query(
    `UPDATE teacher_commissions
     SET status='CREDITED', credited_transaction_id=$2, credited_at=now(),
         confirmed_at=coalesce(confirmed_at, now()), confirmed_by=coalesce(confirmed_by, $3)
     WHERE id=$1`,
    [m.id, x.id, user]
  );
  return { ...x, commissionId: m.id };
}

export async function bulkCreditCommissions(c, b, user, role) {
  ownerOnly(role);
  need(Array.isArray(b.commissionIds) && b.commissionIds.length > 0, 'COMMISSION_IDS_REQUIRED');
  const ids = [...new Set(b.commissionIds.map(id))].sort((a, z) => Number(a) - Number(z));
  need(ids.length === b.commissionIds.length, 'DUPLICATE_COMMISSION_ID');
  const credited = [];
  for (const cid of ids) {
    credited.push(await creditCommission(c, { commissionId: cid, date: b.creditDate ?? b.date, notes: b.notes }, user, role));
  }
  return { creditedCount: credited.length, items: credited };
}

// ------------------------------------------------------------
// Book-Level Aggregated Commissions & Full Distribution
// ------------------------------------------------------------
export async function listAggregatedCommissions(db, query, user) {
  const conds = [`c.status = 'CONFIRMED'`, `c.net > 0`];
  const params = [];
  if (user?.role === 'TEACHER') {
    params.push(id(user.teacher_id));
    conds.push(`c.teacher_id = $${params.length}`);
  } else if (query.get('teacherId')) {
    params.push(id(query.get('teacherId')));
    conds.push(`c.teacher_id = $${params.length}`);
  }
  const where = `WHERE ${conds.join(' AND ')}`;
  const rows = (await db.query(
    `SELECT c.teacher_id,
            c.teacher_name,
            c.book_id,
            c.book_title,
            count(*)::int AS orders_count,
            coalesce(sum(c.quantity), 0)::int AS total_quantity,
            coalesce(sum(c.net), 0) AS total_outstanding
     FROM v_commissions c
     ${where}
     GROUP BY c.teacher_id, c.teacher_name, c.book_id, c.book_title
     HAVING coalesce(sum(c.net), 0) > 0
     ORDER BY c.teacher_name ASC, c.book_title ASC, c.book_id ASC`,
    params
  )).rows;
  return { rows };
}

export async function getBookCommissionDetails(db, teacherId, bookId, user) {
  const tid = id(teacherId);
  const bid = id(bookId);
  if (user?.role === 'TEACHER' && String(user.teacher_id) !== tid) {
    throw new AppError('FORBIDDEN', 403);
  }
  const teacher = await one(db, 'SELECT id, name FROM teachers WHERE id=$1', [tid]);
  if (!teacher) throw new AppError('TEACHER_NOT_FOUND', 404);
  const book = await one(db, 'SELECT id, title FROM books WHERE id=$1', [bid]);
  if (!book) throw new AppError('BOOK_NOT_FOUND', 404);

  const orders = (await db.query(
    `SELECT c.id AS commission_id,
            c.student_order_id,
            coalesce(c.student_order_number, 'SO-' || c.student_order_id) AS order_reference,
            c.student_name,
            so.created_at AS order_date,
            c.quantity,
            c.commission_per_copy,
            c.net AS total_commission,
            CASE WHEN c.status = 'CREDITED' THEN c.net ELSE 0.00 END AS amount_distributed,
            CASE WHEN c.status = 'CONFIRMED' THEN c.net ELSE 0.00 END AS remaining_eligible,
            c.status
     FROM v_commissions c
     JOIN student_orders so ON so.id = c.student_order_id
     WHERE c.teacher_id = $1
       AND c.book_id = $2
       AND c.status = 'CONFIRMED'
       AND c.net > 0
     ORDER BY so.created_at ASC, c.id ASC`,
    [tid, bid]
  )).rows;

  const totalP = orders.reduce((s, r) => s + toPiasters(r.remaining_eligible), 0);
  return {
    teacherId: tid,
    teacherName: teacher.name,
    bookId: bid,
    bookTitle: book.title,
    ordersCount: orders.length,
    totalEligible: fromPiasters(totalP),
    orders,
  };
}

export async function distributeBookCommissions(c, b, user, role) {
  ownerOnly(role);
  const tid = id(b.teacherId);
  const bid = id(b.bookId);

  const teacher = await one(c, 'SELECT id, name FROM teachers WHERE id=$1', [tid]);
  if (!teacher) throw new AppError('TEACHER_NOT_FOUND', 404);
  const book = await one(c, 'SELECT id, title FROM books WHERE id=$1', [bid]);
  if (!book) throw new AppError('BOOK_NOT_FOUND', 404);

  // Lock all eligible CONFIRMED commissions for this teacher + book in deterministic order
  const locked = (await c.query(
    `SELECT tc.id, tc.total_amount, si.student_order_id,
            coalesce(so.order_number, 'SO-' || so.id) AS order_reference,
            (tc.total_amount - coalesce((SELECT sum(amount) FROM commission_reversals WHERE commission_id = tc.id), 0)) AS net
     FROM teacher_commissions tc
     JOIN student_order_items si ON si.id = tc.student_order_item_id
     JOIN student_orders so ON so.id = si.student_order_id
     WHERE tc.teacher_id = $1
       AND si.book_id = $2
       AND tc.status = 'CONFIRMED'
     ORDER BY tc.id ASC
     FOR UPDATE OF tc`,
    [tid, bid]
  )).rows;

  const eligible = locked.filter(r => toPiasters(r.net) > 0);
  need(eligible.length > 0, 'NO_ELIGIBLE_COMMISSIONS', 409);

  const totalP = eligible.reduce((s, r) => s + toPiasters(r.net), 0);
  const totalAmount = fromPiasters(totalP);
  const orderRefs = [...new Set(eligible.map(r => r.order_reference))];
  const commIds = eligible.map(r => r.id);

  const note = optText(b.notes, 500) ?? `توزيع عمولة كتاب: ${book.title} (${orderRefs.join(', ')})`;
  const tx = await postCash(c, tid, 'COMMISSION_CREDIT', totalAmount, 1, { date: b.date, notes: note }, user);

  await c.query(
    `UPDATE teacher_commissions
     SET status = 'CREDITED',
         credited_transaction_id = $2,
         credited_at = now()
     WHERE id = ANY($1::bigint[])`,
    [commIds, tx.id]
  );

  await log(c, user, 'BOOK_COMMISSIONS_DISTRIBUTED', 'teacher_commission', tx.id, tid,
    { bookId: bid, bookTitle: book.title, totalAmount, commissionIds: commIds, orderReferences: orderRefs },
    `توزيع كامل عمولة كتاب "${book.title}" بقيمة ${totalAmount}`);

  const summary = await one(c, 'SELECT cash_balance, confirmed_commission, credited_commission FROM v_teacher_summary WHERE teacher_id=$1', [tid]);
  return {
    transactionId: tx.id,
    teacherId: tid,
    bookId: bid,
    distributedAmount: totalAmount,
    ordersCount: eligible.length,
    commissionIds: commIds,
    cashBalance: summary.cash_balance,
    confirmedCommission: summary.confirmed_commission,
    creditedCommission: summary.credited_commission,
  };
}
