import { AppError, id, positive, money, text, optText, optDate, qty, ownerOnly, staffOrOwner, paymentMethod, toPiasters, fromPiasters, need, one, log, pageParams, paidAmountOrZero } from './services.js';

const lockOrder = async (c, v) => {
  const row = await one(c, 'SELECT * FROM student_orders WHERE id=$1 FOR UPDATE', [id(v)]);
  if (!row) throw new AppError('ORDER_NOT_FOUND', 404);
  return row;
};

export function resolveStudentBookPricing(book, item = {}) {
  if (book.booklet_kind === 'EXTERNAL') {
    const orientation = String(item.orientation ?? '').trim().toUpperCase();
    need(['PORTRAIT', 'LANDSCAPE'].includes(orientation), 'BOOK_ORIENTATION_REQUIRED', 422);
    const storedPrice = orientation === 'PORTRAIT' ? book.external_portrait_price : book.external_landscape_price;
    need(storedPrice !== null && storedPrice !== undefined && String(storedPrice).trim() !== '', 'BOOK_PRICING_MISSING', 422);
    return { orientation, unitPrice: money(storedPrice), teacherId: null, teacherCommission: '0.00' };
  }

  need(book.booklet_kind === 'TEACHER_BOOKLET', 'BOOK_UNAVAILABLE', 422);
  need(book.owner_teacher_id, 'BOOK_NOT_OWNED_BY_TEACHER', 422);
  need(book.selling_price !== null && book.teacher_commission !== null, 'BOOK_PRICING_MISSING', 422);
  return {
    orientation: null,
    unitPrice: money(book.selling_price),
    teacherId: book.owner_teacher_id,
    teacherCommission: money(book.teacher_commission),
  };
}

export function resolveStudentFreePrintPrice(configuredPrice) {
  need(configuredPrice !== null && configuredPrice !== undefined && String(configuredPrice).trim() !== '', 'FREE_PRINT_PRICING_MISSING', 422);
  return money(configuredPrice);
}

const validateStageGrade = (stageValue, gradeValue) => {
  const stage = String(stageValue ?? '').trim().toUpperCase();
  const grade = String(gradeValue ?? '').trim().toUpperCase();
  need(['PRIMARY', 'PREPARATORY', 'SECONDARY'].includes(stage), 'INVALID_EDUCATIONAL_STAGE');
  need(['FIRST', 'SECOND', 'THIRD', 'FOURTH', 'FIFTH', 'SIXTH'].includes(grade), 'INVALID_GRADE_YEAR');
  need(stage === 'PRIMARY' || ['FIRST', 'SECOND', 'THIRD'].includes(grade), 'INVALID_STAGE_GRADE_COMBINATION');
  return { stage, grade };
};

export function resolveStudentOrderItem(book, item = {}) {
  const itemType = String(item.itemType ?? '').trim().toUpperCase();
  need(['EXTERNAL_BOOK', 'TEACHER_BOOKLET'].includes(itemType), 'INVALID_STUDENT_ORDER_ITEM_TYPE');
  need(!['price', 'unitPrice', 'unitSellPrice', 'sellingPrice', 'unit_sell_price', 'selling_price',
    'externalPortraitPrice', 'externalLandscapePrice', 'portraitPrice', 'landscapePrice'].some(key => Object.hasOwn(item, key)), 'CLIENT_PRICE_NOT_ALLOWED');
  qty(item.quantity);

  const { stage, grade } = validateStageGrade(item.educationalStage ?? item.educational_stage, item.gradeYear ?? item.grade_year);
  if (itemType === 'EXTERNAL_BOOK') {
    need(book.booklet_kind === 'EXTERNAL' && !book.owner_teacher_id, 'BOOK_CATEGORY_MISMATCH');
    need(item.teacherId === undefined && item.teacher_id === undefined, 'TEACHER_NOT_ALLOWED_FOR_EXTERNAL_BOOK');
    const subjectName = String(item.subjectName ?? item.subject_name ?? '').trim();
    need(subjectName && subjectName === String(book.subject_name ?? '').trim(), 'BOOK_SUBJECT_MISMATCH');
    need(stage === book.educational_stage && grade === book.grade_year, 'BOOK_GRADE_MISMATCH');
    const pricing = resolveStudentBookPricing(book, item);
    return {
      itemType,
      orientation: pricing.orientation,
      unitPrice: pricing.unitPrice,
      teacherId: null,
      teacherCommission: '0.00',
      educationalStage: stage,
      gradeYear: grade,
      subjectName,
    };
  }

  need(book.booklet_kind === 'TEACHER_BOOKLET', 'BOOK_CATEGORY_MISMATCH');
  const teacherId = id(item.teacherId ?? item.teacher_id);
  need(String(book.owner_teacher_id) === teacherId, 'BOOK_NOT_OWNED_BY_TEACHER');
  need(stage === book.educational_stage && grade === book.grade_year, 'BOOK_GRADE_MISMATCH');
  need(book.agreement_teacher_id === undefined || String(book.agreement_teacher_id) === teacherId, 'TEACHER_BOOK_AGREEMENT_REQUIRED');
  const pricing = resolveStudentBookPricing({
    ...book,
    selling_price: book.agreement_selling_price ?? book.selling_price,
    teacher_commission: book.agreement_teacher_commission ?? book.teacher_commission,
  });
  return {
    itemType,
    orientation: null,
    unitPrice: pricing.unitPrice,
    teacherId,
    teacherCommission: pricing.teacherCommission,
    educationalStage: stage,
    gradeYear: grade,
    subjectName: book.subject_name ?? null,
  };
}

export async function listStudentOrderExternalBooks(db, query = new URLSearchParams()) {
  const conditions = ["b.is_active = true", "b.booklet_kind = 'EXTERNAL'", 'b.owner_teacher_id IS NULL',
    'NOT EXISTS (SELECT 1 FROM teacher_books tb WHERE tb.book_id=b.id)'];
  const params = [];
  const stage = query.get('stage');
  const grade = query.get('grade');
  const subject = query.get('subject');
  if (stage) { params.push(stage.toUpperCase()); conditions.push(`b.educational_stage=$${params.length}`); }
  if (grade) { params.push(grade.toUpperCase()); conditions.push(`b.grade_year=$${params.length}`); }
  if (subject) { params.push(subject); conditions.push(`b.subject_name=$${params.length}`); }
  return (await db.query(
    `SELECT b.id, b.title, b.educational_stage, b.grade_year, b.subject_name,
            b.external_portrait_price, b.external_landscape_price, b.booklet_kind
     FROM books b WHERE ${conditions.join(' AND ')} ORDER BY b.educational_stage, b.grade_year, b.subject_name, b.title, b.id`,
    params
  )).rows;
}

export async function listStudentOrderTeacherBookletGrades(db, teacherId) {
  const tid = id(teacherId);
  return (await db.query(
    `SELECT DISTINCT b.educational_stage, b.grade_year
     FROM books b
     JOIN teachers t ON t.id=b.owner_teacher_id AND t.is_active=true
     JOIN teacher_books tb ON tb.book_id=b.id AND tb.teacher_id=t.id AND tb.is_active=true
     WHERE b.is_active=true AND b.booklet_kind='TEACHER_BOOKLET'
       AND b.owner_teacher_id=$1 AND b.educational_stage IS NOT NULL AND b.grade_year IS NOT NULL
     ORDER BY b.educational_stage, b.grade_year`,
    [tid]
  )).rows;
}

export async function listStudentOrderTeacherBooklets(db, teacherId, stageValue, gradeValue) {
  const tid = id(teacherId);
  const { stage, grade } = validateStageGrade(stageValue, gradeValue);
  return (await db.query(
    `SELECT b.id, b.title, b.owner_teacher_id, b.educational_stage, b.grade_year,
            b.subject_name, tb.student_sell_price AS selling_price,
            tb.teacher_commission_per_copy AS agreement_teacher_commission, b.booklet_kind
     FROM books b
     JOIN teachers t ON t.id=b.owner_teacher_id AND t.is_active=true
     JOIN teacher_books tb ON tb.book_id=b.id AND tb.teacher_id=t.id AND tb.is_active=true
     WHERE b.is_active=true AND b.booklet_kind='TEACHER_BOOKLET'
       AND b.owner_teacher_id=$1 AND b.educational_stage=$2 AND b.grade_year=$3
     ORDER BY b.title, b.id`,
    [tid, stage, grade]
  )).rows;
}

export function summarizeTeacherCommissions(booklets, commissions) {
  const grouped = new Map((booklets || []).map(book => [String(book.book_id ?? book.id), {
    bookId: String(book.book_id ?? book.id),
    bookTitle: book.book_title ?? book.title,
    quantity: 0,
    earnedPiasters: 0,
    transferredPiasters: 0,
    pendingPiasters: 0,
  }]));
  for (const commission of commissions || []) {
    const key = String(commission.book_id);
    const row = grouped.get(key) ?? {
      bookId: key, bookTitle: commission.book_title, quantity: 0,
      earnedPiasters: 0, transferredPiasters: 0, pendingPiasters: 0,
    };
    const netPiasters = Math.max(0, toPiasters(commission.net ?? commission.total_amount ?? 0));
    row.quantity += Number(commission.quantity || 0);
    row.earnedPiasters += netPiasters;
    if (commission.status === 'CREDITED') row.transferredPiasters += netPiasters;
    if (['PENDING', 'CONFIRMED'].includes(commission.status)) row.pendingPiasters += netPiasters;
    grouped.set(key, row);
  }
  return [...grouped.values()].map(({ earnedPiasters, transferredPiasters, pendingPiasters, ...row }) => ({
    ...row,
    earned: fromPiasters(earnedPiasters),
    transferred: fromPiasters(transferredPiasters),
    pending: fromPiasters(pendingPiasters),
  })).sort((a, b) => a.bookTitle.localeCompare(b.bookTitle));
}

export function mergeTeacherLedgerRows(transactions, orders, allocationReversals = [], allocations = []) {
  const signedMoney = value => {
    const textValue = typeof value === 'number' ? value.toFixed(2) : typeof value === 'string' ? value.trim() : '';
    need(/^-?\d{1,9}(\.\d{1,2})?$/.test(textValue), 'INVALID_AMOUNT', 422);
    return textValue;
  };
  const rows = [];
  for (const transaction of transactions || []) {
    const amount = money(transaction.amount);
    const type = transaction.transaction_type;
    rows.push({
      eventId: `transaction-${transaction.id}`,
      eventType: type,
      occurredAt: transaction.occurred_at,
      amount,
      cashEffect: signedMoney(transaction.balance_effect ?? '0'),
      debtEffect: type === 'DEBT_SETTLEMENT' ? fromPiasters(-toPiasters(amount)) : '0.00',
      notes: transaction.notes || '',
      reference: transaction.reference_number || '',
    });
  }
  for (const allocation of allocations || []) {
    rows.push({
      eventId: `allocation-${allocation.id}`,
      eventType: 'TEACHER_PAYMENT_ALLOCATION',
      occurredAt: allocation.allocated_at,
      amount: money(allocation.amount),
      cashEffect: '0.00',
      debtEffect: fromPiasters(-toPiasters(allocation.amount)),
      notes: allocation.notes || `تخصيص دفعة لطلب ${allocation.order_number || ''}`,
      reference: allocation.order_number || '',
    });
  }
  for (const order of orders || []) {
    const total = money(order.total ?? '0');
    rows.push({
      eventId: `order-${order.order_id}`,
      eventType: 'TEACHER_ORDER',
      occurredAt: order.created_at,
      amount: total,
      cashEffect: '0.00',
      debtEffect: total,
      notes: `${order.order_number || `TO-${order.order_id}`} · ${order.status || 'RECORDED'}`,
      reference: order.order_number || `TO-${order.order_id}`,
    });
    if (order.status === 'CANCELLED') {
      const unpaidBeforeCancellation = Math.max(0, toPiasters(total) - toPiasters(order.paid ?? '0'));
      if (unpaidBeforeCancellation > 0) rows.push({
        eventId: `order-cancellation-${order.order_id}`,
        eventType: 'TEACHER_ORDER_CANCELLED',
        occurredAt: order.updated_at || order.created_at,
        amount: fromPiasters(unpaidBeforeCancellation),
        cashEffect: '0.00',
        debtEffect: fromPiasters(-unpaidBeforeCancellation),
        notes: `إلغاء المديونية المتبقية للطلب ${order.order_number || `TO-${order.order_id}`}`,
        reference: order.order_number || `TO-${order.order_id}`,
      });
    }
  }
  for (const reversal of allocationReversals || []) {
    rows.push({
      eventId: `allocation-reversal-${reversal.id}`,
      eventType: 'TEACHER_PAYMENT_REVERSAL',
      occurredAt: reversal.created_at,
      amount: money(reversal.amount),
      cashEffect: '0.00',
      debtEffect: money(reversal.amount),
      notes: reversal.reason || `عكس تخصيص ${reversal.order_number || ''}`,
      reference: reversal.order_number || '',
    });
  }
  return rows.sort((a, b) => new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime() || a.eventId.localeCompare(b.eventId));
}

export async function listTeacherAccountLedger(db, teacherId, query, user) {
  const tid = id(teacherId);
  await getTeacherAccountSummary(db, tid, user);
  if (query.get('fromDate') && query.get('toDate')) {
    const from = optDate(query.get('fromDate'));
    const to = optDate(query.get('toDate'));
    need(from <= to, 'INVALID_DATE_RANGE', 422);
  }
  const dateSql = (column, params, conditions) => {
    if (query.get('fromDate')) { params.push(optDate(query.get('fromDate'))); conditions.push(`${column} >= $${params.length}::date`); }
    if (query.get('toDate')) { params.push(optDate(query.get('toDate'))); conditions.push(`${column} < ($${params.length}::date + 1)`); }
  };
  const txParams = [tid];
  const txWhere = ['a.teacher_id=$1'];
  dateSql('x.occurred_at', txParams, txWhere);
  const transactions = (await db.query(
    `SELECT x.id, x.transaction_type, x.amount, x.balance_effect, x.occurred_at, x.notes, x.payment_method, x.reference_number
     FROM account_transactions x JOIN teacher_accounts a ON a.id=x.account_id
     WHERE ${txWhere.join(' AND ')} ORDER BY x.occurred_at, x.id`, txParams
  )).rows;
  const orderParams = [tid];
  const orderWhere = ['teacher_id=$1'];
  dateSql('created_at', orderParams, orderWhere);
  const orders = (await db.query(
    `SELECT order_id, order_number, status, created_at, updated_at, total, paid, outstanding
     FROM v_teacher_orders WHERE ${orderWhere.join(' AND ')} ORDER BY created_at, order_id`, orderParams
  )).rows;
  const reversalParams = [tid];
  const reversalWhere = ['o.teacher_id=$1'];
  dateSql('r.created_at', reversalParams, reversalWhere);
  const reversals = (await db.query(
    `SELECT r.id, r.amount, r.reason, r.created_at, o.order_number, o.status AS order_status
     FROM teacher_order_payment_reversals r
     JOIN teacher_order_payments p ON p.id=r.allocation_id
     JOIN teacher_orders o ON o.id=p.teacher_order_id
     WHERE ${reversalWhere.join(' AND ')} ORDER BY r.created_at, r.id`, reversalParams
  )).rows;
  const allocationParams = [tid];
  const allocationWhere = ['o.teacher_id=$1'];
  dateSql('p.allocated_at', allocationParams, allocationWhere);
  const allocations = (await db.query(
    `SELECT p.id, p.amount, p.allocated_at, p.notes, o.order_number, o.status AS order_status
     FROM teacher_order_payments p JOIN teacher_orders o ON o.id=p.teacher_order_id
     WHERE ${allocationWhere.join(' AND ')} ORDER BY p.allocated_at, p.id`, allocationParams
  )).rows;
  return mergeTeacherLedgerRows(transactions, orders, reversals, allocations);
}

export async function getTeacherCommissionSummary(db, teacherId, user) {
  const tid = id(teacherId);
  await getTeacherAccountSummary(db, tid, user);
  const booklets = (await db.query(
    `SELECT b.id AS book_id, b.title AS book_title
     FROM books b WHERE b.owner_teacher_id=$1 AND b.booklet_kind='TEACHER_BOOKLET'
     ORDER BY b.title, b.id`, [tid]
  )).rows;
  const commissions = (await db.query(
    `SELECT id, book_id, book_title, student_order_id, student_order_number, student_name,
            quantity, commission_per_copy, total_amount, reversed_amount, net, status, created_at
     FROM v_commissions WHERE teacher_id=$1 ORDER BY created_at DESC, id DESC`, [tid]
  )).rows;
  return { summary: summarizeTeacherCommissions(booklets, commissions), commissions };
}

export async function listStudentOrders(db, query, user) {
  if (user?.role === 'TEACHER') throw new AppError('FORBIDDEN', 403);
  const conds = [];
  const params = [];
  if (query.get('teacherId')) {
    params.push(id(query.get('teacherId')));
    conds.push(`(teacher_id = $${params.length} OR EXISTS (SELECT 1 FROM student_order_items soi WHERE soi.student_order_id=v_student_orders.id AND soi.teacher_id=$${params.length}))`);
  }
  if (query.get('paymentStatus')) { params.push(query.get('paymentStatus')); conds.push(`payment_status = $${params.length}`); }
  if (query.get('deliveryStatus')) { params.push(query.get('deliveryStatus')); conds.push(`delivery_status = $${params.length}`); }
  if (query.get('fromDate')) { params.push(optDate(query.get('fromDate'))); conds.push(`created_at >= $${params.length}::date`); }
  if (query.get('toDate')) { params.push(optDate(query.get('toDate'))); conds.push(`created_at < ($${params.length}::date + 1)`); }
  if (query.get('fromDate') && query.get('toDate')) {
    const from = optDate(query.get('fromDate'));
    const to = optDate(query.get('toDate'));
    need(from <= to, 'INVALID_DATE_RANGE', 422);
  }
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
  const o = await one(db,
    'SELECT v.*, so.guardian_phone FROM v_student_orders v JOIN student_orders so ON so.id=v.id WHERE v.id=$1',
    [oid]
  );
  if (!o) throw new AppError('ORDER_NOT_FOUND', 404);
  const commCols = user?.role === 'OWNER'
    ? ', c.id AS commission_id, c.status AS commission_status, c.total_amount AS commission_total'
    : '';
  const items = (await db.query(
      `SELECT s.id, s.student_order_id, s.book_id, s.quantity, s.unit_sell_price, s.item_notes, s.created_at, s.orientation,
        s.item_type, s.educational_stage, s.grade_year, s.subject_name,
            b.title AS book_title, t.name AS teacher_name, s.teacher_id,
            coalesce((SELECT sum(quantity) FROM student_deliveries WHERE student_order_item_id = s.id), 0) AS delivered,
            coalesce((SELECT sum(quantity) FROM student_cancellation_items WHERE student_order_item_id = s.id), 0) AS cancelled,
            s.quantity
              - coalesce((SELECT sum(quantity) FROM student_deliveries WHERE student_order_item_id = s.id), 0)
              - coalesce((SELECT sum(quantity) FROM student_cancellation_items WHERE student_order_item_id = s.id), 0) AS remaining
            ${commCols}
     FROM student_order_items s
    JOIN books b ON b.id = s.book_id
    LEFT JOIN teachers t ON t.id = s.teacher_id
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
  const freePrinting = (await db.query(
    `SELECT fp.*, coalesce((SELECT sum(quantity) FROM student_free_print_deliveries WHERE student_order_free_printing_id=fp.id), 0) AS delivered,
            coalesce((SELECT sum(quantity) FROM student_free_print_cancellations WHERE free_printing_item_id=fp.id), 0) AS cancelled,
            fp.quantity - coalesce((SELECT sum(quantity) FROM student_free_print_deliveries WHERE student_order_free_printing_id=fp.id), 0)
              - coalesce((SELECT sum(quantity) FROM student_free_print_cancellations WHERE free_printing_item_id=fp.id), 0) AS remaining
     FROM student_order_free_printing fp WHERE fp.student_order_id=$1 ORDER BY fp.id`,
    [oid]
  )).rows;
  const freePrintDeliveries = (await db.query(
    `SELECT d.*, fp.description FROM student_free_print_deliveries d
     JOIN student_order_free_printing fp ON fp.id=d.student_order_free_printing_id
     WHERE fp.student_order_id=$1 ORDER BY d.id`, [oid]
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
  return { ...o, items, freePrinting, payments, deliveries, freePrintDeliveries, cancellations, refunds };
}

export async function createStudentOrder(c, b, user, role) {
  staffOrOwner(role);
  const bookItems = Array.isArray(b.items) ? b.items : [];
  const freePrintItems = Array.isArray(b.freePrinting) ? b.freePrinting : Array.isArray(b.freePrintItems) ? b.freePrintItems : [];
  need(bookItems.length + freePrintItems.length > 0, 'ITEMS_REQUIRED');
  const studentPhone = text(b.studentPhone ?? b.phone, 'STUDENT_PHONE_REQUIRED', 40);
  need(/^[0-9+\-\s()]{5,40}$/.test(studentPhone), 'INVALID_PHONE', 422);
  const preparedBooks = [];
  for (const i of bookItems) {
    const bookId = id(i.bookId);
    const book = await one(c,
      `SELECT id, title, owner_teacher_id, selling_price, teacher_commission, external_portrait_price,
              external_landscape_price, booklet_kind, educational_stage, grade_year, subject_name, is_active
       FROM books WHERE id=$1 FOR SHARE`,
      [bookId]
    );
    need(book && book.is_active, 'BOOK_UNAVAILABLE', 422);
    let pricedBook = book;
    if (i.itemType === 'TEACHER_BOOKLET') {
      need(book.booklet_kind === 'TEACHER_BOOKLET', 'BOOK_CATEGORY_MISMATCH');
      const teacherId = id(i.teacherId ?? i.teacher_id);
      need(String(book.owner_teacher_id) === teacherId, 'BOOK_NOT_OWNED_BY_TEACHER');
      need(await one(c, 'SELECT 1 FROM teachers WHERE id=$1 AND is_active FOR SHARE', [teacherId]), 'TEACHER_UNAVAILABLE');
      const agreement = await one(c,
        `SELECT teacher_id AS agreement_teacher_id,
                student_sell_price AS agreement_selling_price,
                teacher_commission_per_copy AS agreement_teacher_commission
         FROM teacher_books WHERE teacher_id=$1 AND book_id=$2 AND is_active=true FOR SHARE`,
        [teacherId, bookId]
      );
      need(agreement, 'TEACHER_BOOK_AGREEMENT_REQUIRED');
      pricedBook = { ...book, ...agreement };
    }
    const pricing = resolveStudentOrderItem(pricedBook, i);
    preparedBooks.push({ input: i, book, pricing });
  }
  const primaryTeacherId = preparedBooks.find(row => row.pricing.teacherId)?.pricing.teacherId ?? null;
  const freePrintPrice = freePrintItems.length
    ? resolveStudentFreePrintPrice((await one(c, "SELECT value FROM settings WHERE key='free_print_unit_price'"))?.value)
    : null;
  const orderDate = optDate(b.orderDate ?? b.date);
  const deliveryDate = optDate(b.deliveryDate ?? b.dueDate);
  const paidAmount = paidAmountOrZero(b.paidAmount ?? b.initialPaidAmount);
  let totalPiasters = 0;
  for (const { input: i, pricing } of preparedBooks) totalPiasters += toPiasters(pricing.unitPrice) * qty(i.quantity);
  for (const i of freePrintItems) totalPiasters += toPiasters(freePrintPrice) * qty(i.quantity);
  need(toPiasters(paidAmount) <= totalPiasters, 'OVERPAYMENT', 409);
  const paidMethod = paymentMethod(b.paidPaymentMethod ?? b.paymentMethod, true);
  const paidReference = optText(b.paidReference ?? b.reference, 100);
  const paidNotes = optText(b.paidNotes ?? b.notes, 500);
  const o = await one(c,
    `INSERT INTO student_orders(teacher_id, student_name, student_phone, guardian_phone, paid_amount, delivery_date, status, notes, created_by, created_at)
     VALUES($1, $2, $3, $3, $4, coalesce($5::date, coalesce($6::date, now()::date) + 2), 'RECORDED', $7, $8, coalesce($6::date, now())) RETURNING id`,
    [primaryTeacherId, text(b.studentName), studentPhone, paidAmount, deliveryDate, orderDate, optText(b.notes, 1000), user]
  );
  await c.query(`UPDATE student_orders SET order_number='SO-'||id, invoice_number='SO-'||LPAD(id::text, 8, '0') WHERE id=$1`, [o.id]);

  for (const { input: i, book, pricing } of preparedBooks) {
    await c.query(
      `INSERT INTO student_order_items(student_order_id, book_id, teacher_id, quantity, unit_sell_price,
         teacher_commission_per_copy, item_notes, orientation, item_type, educational_stage, grade_year, subject_name)
       VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [o.id, book.id, pricing.teacherId, qty(i.quantity), pricing.unitPrice, pricing.teacherCommission,
        optText(i.notes, 300), pricing.orientation, pricing.itemType, pricing.educationalStage,
        pricing.gradeYear, pricing.subjectName]
    );
  }
  for (const i of freePrintItems) {
    await c.query(
      `INSERT INTO student_order_free_printing(student_order_id, description, quantity, unit_price, notes)
       VALUES($1, $2, $3, $4, $5)`,
      [o.id, optText(i.description, 300), qty(i.quantity), freePrintPrice, optText(i.notes, 300)]
    );
  }
  if (toPiasters(paidAmount) > 0) {
    await c.query(
      `INSERT INTO student_order_payments(student_order_id, amount, paid_at, payment_method, reference_number, notes, received_by)
       VALUES($1, $2, coalesce($3::date, now()), $4, $5, $6, $7)`,
      [o.id, paidAmount, orderDate, paidMethod, paidReference, paidNotes || 'دفعة عند التسجيل', user]
    );
  }
  await log(c, user, 'STUDENT_ORDER_CREATED', 'student_order', o.id, primaryTeacherId,
    { studentName: b.studentName, bookItems: bookItems.length, freePrintItems: freePrintItems.length, paidAmount, deliveryDate: deliveryDate ?? null },
    `إنشاء طلب طالب SO-${o.id}`);
  return one(c, 'SELECT * FROM v_student_orders WHERE id=$1', [o.id]);
}

export async function updateStudentOrder(c, orderId, b, user, role) {
  staffOrOwner(role);
  const o = await lockOrder(c, orderId);
  const studentName = b.studentName !== undefined ? text(b.studentName) : o.student_name;
  const studentPhone = b.studentPhone !== undefined ? text(b.studentPhone, 'STUDENT_PHONE_REQUIRED', 40) : o.student_phone;
  if (b.studentPhone !== undefined) need(/^[0-9+\-\s()]{5,40}$/.test(studentPhone), 'INVALID_PHONE', 422);
  const deliveryDate = b.deliveryDate !== undefined ? optDate(b.deliveryDate) : o.delivery_date;
  if (b.deliveryDate !== undefined && deliveryDate) need(/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate), 'INVALID_DATE', 422);
  const notes = b.notes !== undefined ? optText(b.notes, 1000) : o.notes;
  await c.query(
    'UPDATE student_orders SET student_name=$2, student_phone=$3, guardian_phone=$3, delivery_date=$4, notes=$5, updated_at=now() WHERE id=$1',
    [o.id, studentName, studentPhone, deliveryDate, notes]
  );
  await log(c, user, 'STUDENT_ORDER_UPDATED', 'student_order', o.id, o.teacher_id, { studentName, deliveryDate }, `تحديث بيانات طلب طالب SO-${o.id}`);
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
  const freeItems = (await c.query(
    `SELECT fp.id, fp.quantity
       - coalesce((SELECT sum(quantity) FROM student_free_print_deliveries WHERE student_order_free_printing_id=fp.id), 0)
       - coalesce((SELECT sum(quantity) FROM student_free_print_cancellations WHERE free_printing_item_id=fp.id), 0) AS left
     FROM student_order_free_printing fp WHERE fp.student_order_id=$1 ORDER BY fp.id FOR UPDATE`, [o.id]
  )).rows;

  const remainingItems = items.filter(i => Number(i.left) > 0);
  const remainingFreeItems = freeItems.filter(i => Number(i.left) > 0);
  const outstandingNum = Number(summary.outstanding);

  if (outstandingNum <= 0 && remainingItems.length === 0 && remainingFreeItems.length === 0) {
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
  for (const it of remainingFreeItems) {
    await c.query(
      'INSERT INTO student_free_print_deliveries(student_order_free_printing_id, quantity, delivered_at, delivered_by, notes) VALUES($1, $2, coalesce($3::date, now()), $4, $5)',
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
    { paymentId, amount: summary.outstanding, method, deliveredItems: remainingItems.length, deliveredFreePrintItems: remainingFreeItems.length, confirmedCommissions: confirmed.rowCount },
    `تم استلام وسداد طلب الطالب SO-${o.id}`);

  return one(c, 'SELECT * FROM v_student_orders WHERE id=$1', [o.id]);
}

export async function payStudent(c, b, user, role) {
  staffOrOwner(role);
  const o = await lockOrder(c, b.orderId);
  const amount = positive(b.amount);
  const summary = await one(c, 'SELECT outstanding FROM v_student_orders WHERE id=$1', [o.id]);
  need(Number(summary?.outstanding || 0) >= Number(amount), 'OVERPAYMENT', 409);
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
  if (b.freePrintItemId) {
    const freeId = id(b.freePrintItemId);
    const freeItem = await one(c,
      `SELECT fp.id, fp.student_order_id, fp.quantity
      - coalesce((SELECT sum(quantity) FROM student_free_print_deliveries WHERE student_order_free_printing_id=fp.id), 0)
       - coalesce((SELECT sum(quantity) FROM student_free_print_cancellations WHERE free_printing_item_id=fp.id), 0) AS remaining
       FROM student_order_free_printing fp WHERE fp.id=$1 AND fp.student_order_id=$2 FOR UPDATE`, [freeId, o.id]
    );
    need(freeItem, 'NOTHING_TO_DELIVER');
    const amount = qty(b.quantity);
    need(amount <= Number(freeItem.remaining), 'DELIVERY_EXCEEDS_REMAINING', 409);
    await c.query(
      'INSERT INTO student_free_print_deliveries(student_order_free_printing_id, quantity, delivered_at, delivered_by, notes) VALUES($1,$2,coalesce($3::date, now()),$4,$5)',
      [freeId, amount, delDate, user, note]
    );
    await log(c, user, 'STUDENT_FREE_PRINT_DELIVERY', 'student_order', o.id, o.teacher_id, { freePrintItemId: freeId, quantity: amount }, `تسليم طباعة حرة من طلب الطالب SO-${o.id}`);
    return { orderId: o.id, freePrintItemId: freeId, delivered: amount };
  }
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
  const seenDeliveryItems = new Set();
  for (const [item, n] of list) {
    need(!seenDeliveryItems.has(item), 'DUPLICATE_DELIVERY_ITEM', 422);
    seenDeliveryItems.add(item);
    const remaining = items.find(i => i.id === item);
    need(remaining && n <= Number(remaining.left), 'DELIVERY_EXCEEDS_REMAINING', 409);
  }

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
  let ids;
  if (b.teacherId !== undefined && b.teacherId !== null) {
    const teacherId = id(b.teacherId);
    ids = (await c.query(
      `SELECT id FROM teacher_commissions
       WHERE teacher_id=$1 AND status IN ('PENDING','CONFIRMED')
         AND total_amount - coalesce((SELECT sum(amount) FROM commission_reversals WHERE commission_id=teacher_commissions.id),0) > 0
       ORDER BY id FOR UPDATE`, [teacherId]
    )).rows.map(row => row.id);
  } else {
    need(Array.isArray(b.commissionIds) && b.commissionIds.length > 0, 'COMMISSION_IDS_REQUIRED');
    ids = [...new Set(b.commissionIds.map(id))].sort((a, z) => Number(a) - Number(z));
    need(ids.length === b.commissionIds.length, 'DUPLICATE_COMMISSION_ID');
  }
  need(ids.length > 0, 'NO_ELIGIBLE_COMMISSIONS', 409);
  const credited = [];
  for (const commissionId of ids) {
    credited.push(await creditCommission(c, { commissionId, date: b.creditDate ?? b.date, notes: b.notes }, user, role));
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

  const note = optText(b.notes, 500) ?? `توزيع عمولة مذكرة: ${book.title} (${orderRefs.join(', ')})`;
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
    `توزيع كامل عمولة مذكرة "${book.title}" بقيمة ${totalAmount}`);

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
