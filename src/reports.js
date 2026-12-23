import { AppError, id, optDate, one } from './services.js';

// ------------------------------------------------------------
// Dashboard Summary (strict separation of financial concepts)
// ------------------------------------------------------------
export async function dashboardSummary(db, user) {
  if (user?.role === 'TEACHER') {
    const tid = id(user.teacher_id);
    const t = await one(db, 'SELECT * FROM v_teacher_summary WHERE teacher_id = $1', [tid]);
    return {
      teacher_order_debt_total: t?.order_debt ?? '0.00',
      teacher_unallocated_payments_total: t?.unallocated_payments ?? '0.00',
      teacher_cash_account_balance_total: t?.cash_balance ?? '0.00',
      pending_teacher_commissions_total: t?.pending_commission ?? '0.00',
      confirmed_teacher_commissions_total: t?.confirmed_commission ?? '0.00',
      credited_teacher_commissions_total: t?.credited_commission ?? '0.00',
      recovery_due_total: t?.recovery_due ?? '0.00',
      recentActivity: [],
    };
  }
  const summary = await one(db, `
    SELECT
      (SELECT coalesce(sum(outstanding), 0) FROM v_teacher_order_debt) AS teacher_order_debt_total,
      (SELECT coalesce(sum(unallocated), 0) FROM v_teacher_payments) AS teacher_unallocated_payments_total,
      (SELECT coalesce(sum(x.balance_effect), 0) FROM account_transactions x WHERE x.transaction_type <> 'TEACHER_PAYMENT') AS teacher_cash_account_balance_total,
      (SELECT coalesce(sum(net), 0) FROM v_commissions WHERE status = 'PENDING') AS pending_teacher_commissions_total,
      (SELECT coalesce(sum(net), 0) FROM v_commissions WHERE status = 'CONFIRMED') AS confirmed_teacher_commissions_total,
      (SELECT coalesce(sum(total_amount), 0) FROM teacher_commissions WHERE status = 'CREDITED') AS credited_teacher_commissions_total,
      (SELECT coalesce(sum(due), 0) FROM v_recoveries) AS recovery_due_total,
      (SELECT coalesce(sum(total), 0) FROM v_student_orders) AS student_orders_sales_total,
      (SELECT coalesce(sum(paid - refunded), 0) FROM v_student_orders) AS student_payments_collected_total,
      (SELECT coalesce(sum(outstanding), 0) FROM v_student_orders) AS student_orders_outstanding_total,
      (SELECT coalesce(sum(refund_due), 0) FROM v_student_orders) AS student_refund_due_total,
      (SELECT count(*) FROM teacher_orders WHERE status <> 'CANCELLED') AS teacher_orders_count,
      (SELECT count(*) FROM student_orders) AS student_orders_count,
      (SELECT count(*) FROM student_orders o JOIN v_student_orders v ON v.id=o.id WHERE v.delivery_status IN ('NOT_DELIVERED','PARTIAL')) AS student_awaiting_delivery_count,
      (SELECT count(*) FROM teachers WHERE is_active) AS active_teachers_count,
      (SELECT count(*) FROM books WHERE is_active) AS active_books_count
  `);
  const recentActivity = (await db.query(
    `SELECT l.id, l.event_type, l.entity_type, l.entity_id, l.teacher_id, l.title, l.created_by, l.created_at, t.name AS teacher_name
     FROM logs l LEFT JOIN teachers t ON t.id = l.teacher_id
     ORDER BY l.id DESC LIMIT 12`
  )).rows;
  return { ...summary, recentActivity };
}

// ------------------------------------------------------------
// Global Search
// ------------------------------------------------------------
export async function globalSearch(db, query, user) {
  const q = query.get('q')?.trim() ?? '';
  if (q.length < 1) return { teachers: [], books: [], teacherOrders: [], studentOrders: [] };
  const pat = `%${q}%`;
  if (user?.role === 'TEACHER') {
    const tid = id(user.teacher_id);
    const [books, teacherOrders] = await Promise.all([
      db.query(`SELECT id, title, is_active FROM books WHERE owner_teacher_id = $2 AND title ILIKE $1 ORDER BY title LIMIT 8`, [pat, tid]),
      db.query(`SELECT order_id, order_number, teacher_name, total, outstanding, payment_status FROM v_teacher_orders WHERE teacher_id = $2 AND (order_number ILIKE $1 OR teacher_name ILIKE $1) ORDER BY order_id DESC LIMIT 8`, [pat, tid]),
    ]);
    return { teachers: [], books: books.rows, teacherOrders: teacherOrders.rows, studentOrders: [] };
  }
  const [teachers, books, teacherOrders, studentOrders] = await Promise.all([
    db.query(`SELECT id, name, phone_number, is_active FROM teachers WHERE name ILIKE $1 OR coalesce(phone_number,'') ILIKE $1 ORDER BY name LIMIT 8`, [pat]),
    db.query(`SELECT id, title, is_active FROM books WHERE title ILIKE $1 OR coalesce(description,'') ILIKE $1 ORDER BY title LIMIT 8`, [pat]),
    db.query(`SELECT order_id, order_number, teacher_name, total, outstanding, payment_status FROM v_teacher_orders WHERE order_number ILIKE $1 OR teacher_name ILIKE $1 ORDER BY order_id DESC LIMIT 8`, [pat]),
    db.query(`SELECT id, order_number, student_name, teacher, total, outstanding, payment_status, delivery_status FROM v_student_orders WHERE order_number ILIKE $1 OR student_name ILIKE $1 OR teacher ILIKE $1 ORDER BY id DESC LIMIT 8`, [pat]),
  ]);
  return {
    teachers: teachers.rows,
    books: books.rows,
    teacherOrders: teacherOrders.rows,
    studentOrders: studentOrders.rows,
  };
}

// ------------------------------------------------------------
// Reports Engine (Allow-listed read-only SQL reports)
// ------------------------------------------------------------
export async function runReport(db, name, query) {
  const conds = [];
  const params = [];
  const addTeacher = col => {
    if (query.get('teacherId')) { params.push(id(query.get('teacherId'))); conds.push(`${col} = $${params.length}`); }
  };
  const addDates = col => {
    if (query.get('fromDate')) { params.push(optDate(query.get('fromDate'))); conds.push(`${col} >= $${params.length}::date`); }
    if (query.get('toDate')) { params.push(optDate(query.get('toDate'))); conds.push(`${col} < ($${params.length}::date + 1)`); }
  };
  const where = () => conds.length ? `WHERE ${conds.join(' AND ')}` : '';

  switch (name) {
    case 'teachers-financial-summary': {
      addTeacher('t.id');
      if (query.get('includeInactive') !== 'true') conds.push('t.is_active = true');
      const rows = (await db.query(
        `SELECT t.id AS teacher_id, t.name AS teacher_name, t.is_active,
                coalesce(to_agg.order_total, 0) AS order_total,
                coalesce(to_agg.allocated_paid, 0) AS allocated_paid,
                v.order_debt,
                v.unallocated_payments,
                coalesce(tx_agg.deposits, 0) AS deposits,
                coalesce(tx_agg.withdrawals, 0) AS withdrawals,
                coalesce(tx_agg.commission_credits, 0) AS commission_credits,
                v.cash_balance,
                v.pending_commission,
                v.credited_commission,
                v.recovery_due
         FROM teachers t
         JOIN v_teacher_summary v ON v.teacher_id = t.id
         LEFT JOIN (
           SELECT teacher_id, sum(total) AS order_total, sum(paid) AS allocated_paid
           FROM v_teacher_order_debt GROUP BY 1
         ) to_agg ON to_agg.teacher_id = t.id
         LEFT JOIN (
           SELECT a.teacher_id,
                  sum(CASE WHEN x.transaction_type='DEPOSIT' THEN x.amount ELSE 0 END) AS deposits,
                  sum(CASE WHEN x.transaction_type='WITHDRAWAL' THEN x.amount ELSE 0 END) AS withdrawals,
                  sum(CASE WHEN x.transaction_type='COMMISSION_CREDIT' THEN x.amount ELSE 0 END) AS commission_credits
           FROM account_transactions x
           JOIN teacher_accounts a ON a.id = x.account_id
           GROUP BY 1
         ) tx_agg ON tx_agg.teacher_id = t.id
         ${where()}
         ORDER BY t.id`,
        params
      )).rows;
      return {
        report: name,
        columns: [
          ['teacher_name', 'المدرس'],
          ['order_total', 'إجمالي طلبات المدرس'],
          ['allocated_paid', 'المسدد والموزع'],
          ['order_debt', 'المديونية المتبقية'],
          ['unallocated_payments', 'دفعات غير موزعة'],
          ['cash_balance', 'الرصيد النقدي المنفصل'],
          ['pending_commission', 'عمولات معلقة'],
          ['recovery_due', 'مستحق استرداد'],
        ],
        rows,
      };
    }

    case 'teacher-order-debt': {
      addTeacher('teacher_id');
      addDates('created_at');
      if (query.get('onlyOutstanding') === 'true') conds.push('outstanding > 0');
      conds.push(`status <> 'CANCELLED'`);
      const rows = (await db.query(
        `SELECT order_number, teacher_name, to_char(created_at AT TIME ZONE 'Africa/Cairo','YYYY-MM-DD') AS order_date,
                total, paid, outstanding, payment_status
         FROM v_teacher_orders ${where()} ORDER BY order_id DESC`,
        params
      )).rows;
      return {
        report: name,
        columns: [
          ['order_number', 'رقم الطلب'],
          ['teacher_name', 'المدرس'],
          ['order_date', 'التاريخ'],
          ['total', 'الإجمالي'],
          ['paid', 'المسدد'],
          ['outstanding', 'المتبقي'],
          ['payment_status', 'حالة السداد'],
        ],
        rows,
      };
    }

    case 'student-sales': {
      addTeacher('teacher_id');
      addDates('created_at');
      if (query.get('paymentStatus')) { params.push(query.get('paymentStatus')); conds.push(`payment_status = $${params.length}`); }
      if (query.get('deliveryStatus')) { params.push(query.get('deliveryStatus')); conds.push(`delivery_status = $${params.length}`); }
      const rows = (await db.query(
        `SELECT order_number, student_name, teacher,
                to_char(created_at AT TIME ZONE 'Africa/Cairo','YYYY-MM-DD') AS order_date,
                ordered, delivered, cancelled, total, paid, refunded, outstanding, refund_due,
                payment_status, delivery_status
         FROM v_student_orders ${where()} ORDER BY id DESC`,
        params
      )).rows;
      return {
        report: name,
        columns: [
          ['order_number', 'رقم الطلب'],
          ['student_name', 'الطالب'],
          ['teacher', 'المدرس'],
          ['order_date', 'التاريخ'],
          ['ordered', 'المطلوب'],
          ['delivered', 'المسلّم'],
          ['total', 'الإجمالي'],
          ['paid', 'المدفوع'],
          ['outstanding', 'المتبقي'],
          ['payment_status', 'السداد'],
          ['delivery_status', 'التسليم'],
        ],
        rows,
      };
    }

    case 'student-collections': {
      addTeacher('o.teacher_id');
      addDates('p.paid_at');
      if (query.get('method')) { params.push(query.get('method')); conds.push(`p.payment_method = $${params.length}`); }
      const rows = (await db.query(
        `SELECT p.id, o.order_number, o.student_name, t.name AS teacher_name,
                p.amount, p.payment_method, p.reference_number,
                to_char(p.paid_at AT TIME ZONE 'Africa/Cairo','YYYY-MM-DD') AS paid_date,
                p.received_by, p.notes
         FROM student_order_payments p
         JOIN student_orders o ON o.id = p.student_order_id
         JOIN teachers t ON t.id = o.teacher_id
         ${where()} ORDER BY p.id DESC`,
        params
      )).rows;
      return {
        report: name,
        columns: [
          ['order_number', 'رقم الطلب'],
          ['student_name', 'الطالب'],
          ['teacher_name', 'المدرس'],
          ['amount', 'المبلغ المحصّل'],
          ['payment_method', 'الطريقة'],
          ['paid_date', 'تاريخ التحصيل'],
          ['received_by', 'المستخدم'],
        ],
        rows,
      };
    }

    case 'teacher-account-ledger': {
      addTeacher('a.teacher_id');
      addDates('x.occurred_at');
      conds.push(`x.transaction_type <> 'TEACHER_PAYMENT'`);
      if (query.get('type')) { params.push(query.get('type')); conds.push(`x.transaction_type = $${params.length}`); }
      const rows = (await db.query(
        `SELECT x.id, t.name AS teacher_name, x.transaction_type, x.amount, x.balance_effect,
                to_char(x.occurred_at AT TIME ZONE 'Africa/Cairo','YYYY-MM-DD') AS tx_date,
                x.payment_method, x.reference_number, x.notes, x.created_by
         FROM account_transactions x
         JOIN teacher_accounts a ON a.id = x.account_id
         JOIN teachers t ON t.id = a.teacher_id
         ${where()} ORDER BY x.id DESC`,
        params
      )).rows;
      return {
        report: name,
        columns: [
          ['id', '#'],
          ['teacher_name', 'المدرس'],
          ['transaction_type', 'النوع'],
          ['amount', 'المبلغ'],
          ['balance_effect', 'الأثر على الرصيد'],
          ['tx_date', 'التاريخ'],
          ['notes', 'ملاحظات'],
          ['created_by', 'المستخدم'],
        ],
        rows,
      };
    }

    case 'teacher-commissions': {
      addTeacher('teacher_id');
      addDates('created_at');
      if (query.get('status')) { params.push(query.get('status')); conds.push(`status = $${params.length}`); }
      const rows = (await db.query(
        `SELECT id, teacher_name, student_order_number, student_name, book_title,
                quantity, commission_per_copy, total_amount, reversed_amount, net, status,
                to_char(created_at AT TIME ZONE 'Africa/Cairo','YYYY-MM-DD') AS created_date
         FROM v_commissions ${where()} ORDER BY id DESC`,
        params
      )).rows;
      return {
        report: name,
        columns: [
          ['teacher_name', 'المدرس'],
          ['student_order_number', 'طلب الطالب'],
          ['student_name', 'الطالب'],
          ['book_title', 'المذكرة'],
          ['quantity', 'الكمية'],
          ['commission_per_copy', 'العمولة/نسخة'],
          ['net', 'صافي العمولة'],
          ['status', 'الحالة'],
          ['created_date', 'التاريخ'],
        ],
        rows,
      };
    }

    default:
      throw new AppError('REPORT_NOT_FOUND', 404);
  }
}

// Neutralize CSV formula injection (Excel/Sheets)
const csvCell = v => {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n\r]/.test(s)) return `"${s.replaceAll('"', '""')}"`;
  return s;
};

export function toCsv(report) {
  const header = report.columns.map(([, label]) => csvCell(label)).join(',');
  const lines = report.rows.map(r => report.columns.map(([key]) => csvCell(r[key])).join(','));
  // UTF-8 BOM so Microsoft Excel displays Arabic properly
  return '\uFEFF' + [header, ...lines].join('\r\n');
}
