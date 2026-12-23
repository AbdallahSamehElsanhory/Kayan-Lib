import { AppError, id, need, one } from './services.js';

export const REPORT_TYPES = {
  INVENTORY: 'INVENTORY',
  FINANCIAL: 'FINANCIAL',
};

const fmtDateCairo = d => new Date(d).toLocaleDateString('ar-EG', { timeZone: 'Africa/Cairo' });
const fmtTimeCairo = iso => new Date(iso).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' });

/**
 * Builds a strictly whitelisted, teacher-safe DTO for the Full Teacher Inventory Report.
 * Contains no database IDs, table names, internal logs, tokens, or owner instructions.
 */
export async function buildTeacherInventoryDto(db, teacherId, at = new Date().toISOString()) {
  const tid = id(teacherId);
  const t = await one(db,
    `SELECT t.name, v.order_debt, v.cash_balance, v.pending_commission,
            v.confirmed_commission, v.credited_commission, v.unallocated_payments
     FROM teachers t
     JOIN v_teacher_summary v ON v.teacher_id = t.id
     WHERE t.id = $1`,
    [tid]
  );
  if (!t) throw new AppError('TEACHER_NOT_FOUND', 404);

  const books = (await db.query(
    `SELECT b.title, b.selling_price, b.is_active,
            coalesce((SELECT sum(toi.quantity)
                      FROM teacher_order_items toi
                      JOIN teacher_orders tor ON tor.id = toi.teacher_order_id
                      WHERE toi.book_id = b.id AND tor.status <> 'CANCELLED'), 0) AS teacher_ordered_qty,
            coalesce((SELECT sum(soi.quantity - coalesce(sci.q, 0))
                      FROM student_order_items soi
                      LEFT JOIN (SELECT student_order_item_id, sum(quantity) AS q FROM student_cancellation_items GROUP BY 1) sci ON sci.student_order_item_id = soi.id
                      WHERE soi.book_id = b.id), 0) AS student_ordered_qty,
            coalesce((SELECT sum(sd.quantity)
                      FROM student_deliveries sd
                      JOIN student_order_items soi ON soi.id = sd.student_order_item_id
                      WHERE soi.book_id = b.id), 0) AS student_delivered_qty,
            coalesce((SELECT sum(vc.net) FROM v_commissions vc WHERE vc.book_id = b.id AND vc.status = 'CONFIRMED'), 0) AS confirmed_commission,
            coalesce((SELECT sum(vc.net) FROM v_commissions vc WHERE vc.book_id = b.id AND vc.status = 'PENDING'), 0) AS pending_commission
     FROM books b
     WHERE b.owner_teacher_id = $1
     ORDER BY b.title`,
    [tid]
  )).rows;

  const totalStudentOrdered = books.reduce((s, b) => s + Number(b.student_ordered_qty), 0);
  const totalStudentDelivered = books.reduce((s, b) => s + Number(b.student_delivered_qty), 0);

  return {
    reportTitle: 'تقرير جردي كامل للمدرس',
    generatedAt: fmtTimeCairo(at),
    teacherName: String(t.name),
    books: books.map(b => {
      const ordered = Number(b.student_ordered_qty);
      const delivered = Number(b.student_delivered_qty);
      return {
        title: String(b.title),
        sellingPrice: String(b.selling_price ?? '0.00'),
        teacherOrderedQty: Number(b.teacher_ordered_qty),
        studentOrderedQty: ordered,
        studentDeliveredQty: delivered,
        studentOutstandingQty: Math.max(0, ordered - delivered),
        confirmedCommission: String(b.confirmed_commission),
        pendingCommission: String(b.pending_commission),
        active: Boolean(b.is_active),
      };
    }),
    summary: {
      booksCount: books.length,
      totalStudentOrdered,
      totalStudentDelivered,
      totalStudentOutstanding: Math.max(0, totalStudentOrdered - totalStudentDelivered),
      confirmedUndistributedCommission: String(t.confirmed_commission),
      pendingCommission: String(t.pending_commission),
      creditedCommission: String(t.credited_commission),
      cashBalance: String(t.cash_balance),
      teacherOrderDebt: String(t.order_debt),
    },
  };
}

/**
 * Builds a strictly whitelisted, teacher-safe DTO for the Teacher Financial Report.
 * Clearly separates money owed TO the teacher from money owed BY the teacher.
 */
export async function buildTeacherFinancialDto(db, teacherId, at = new Date().toISOString()) {
  const tid = id(teacherId);
  const t = await one(db,
    `SELECT t.name, v.order_debt, v.cash_balance, v.pending_commission,
            v.confirmed_commission, v.credited_commission, v.unallocated_payments, v.recovery_due
     FROM teachers t
     JOIN v_teacher_summary v ON v.teacher_id = t.id
     WHERE t.id = $1`,
    [tid]
  );
  if (!t) throw new AppError('TEACHER_NOT_FOUND', 404);

  const orderTotals = await one(db,
    'SELECT coalesce(sum(total), 0) AS total, coalesce(sum(paid), 0) AS paid FROM v_teacher_order_debt WHERE teacher_id = $1',
    [tid]
  );

  const openOrders = (await db.query(
    `SELECT o.order_number,
            to_char(o.created_at AT TIME ZONE 'Africa/Cairo', 'YYYY-MM-DD') AS day,
            d.total, d.paid, d.outstanding
     FROM v_teacher_order_debt d
     JOIN teacher_orders o ON o.id = d.order_id
     WHERE d.teacher_id = $1 AND d.outstanding > 0
     ORDER BY o.created_at, o.id`,
    [tid]
  )).rows;

  const totalEarned = (
    Number(t.pending_commission) +
    Number(t.confirmed_commission) +
    Number(t.credited_commission)
  ).toFixed(2);

  return {
    reportTitle: 'تقرير الحساب المالي للمدرس',
    generatedAt: fmtTimeCairo(at),
    teacherName: String(t.name),
    owedToTeacher: {
      totalCommissionEarned: totalEarned,
      totalCommissionConfirmed: (Number(t.confirmed_commission) + Number(t.credited_commission)).toFixed(2),
      totalCommissionDistributed: String(t.credited_commission),
      undistributedCommissionBalance: String(t.confirmed_commission),
      pendingCommission: String(t.pending_commission),
      cashAccountBalance: String(t.cash_balance),
    },
    owedByTeacher: {
      totalTeacherOrders: String(orderTotals.total),
      totalPaymentsAllocated: String(orderTotals.paid),
      unallocatedPayments: String(t.unallocated_payments),
      remainingOrderDebt: String(t.order_debt),
      recoveryDue: String(t.recovery_due),
    },
    openOrders: openOrders.slice(0, 30).map(r => ({
      orderNumber: String(r.order_number || ''),
      date: String(r.day || ''),
      total: String(r.total),
      paid: String(r.paid),
      remaining: String(r.outstanding),
    })),
    extraOpenOrdersCount: Math.max(0, openOrders.length - 30),
  };
}

export function formatTeacherInventoryMessage(dto) {
  const lines = [
    dto.reportTitle,
    `الأستاذ: ${dto.teacherName}`,
    `تاريخ التقرير: ${dto.generatedAt}`,
    '',
    `المذكرات المسجلة (${dto.summary.booksCount}):`,
  ];

  if (!dto.books.length) {
    lines.push('لا توجد مذكرات مسجلة حالياً.');
  } else {
    for (const b of dto.books.slice(0, 25)) {
      lines.push(
        `- ${b.title}` +
        ` | سعر البيع: ${b.sellingPrice} ج.م` +
        ` | طلبات الطلاب: ${b.studentOrderedQty} (تم تسليم: ${b.studentDeliveredQty}، متبقي: ${b.studentOutstandingQty})`
      );
    }
    if (dto.books.length > 25) {
      lines.push(`و${dto.books.length - 25} مذكرات أخرى ضمن الإجمالي.`);
    }
  }

  lines.push(
    '',
    'ملخص الجرد والأرصدة:',
    `- إجمالي نسخ طلبات الطلاب: ${dto.summary.totalStudentOrdered}`,
    `- إجمالي النسخ المسلمة للطلاب: ${dto.summary.totalStudentDelivered}`,
    `- إجمالي النسخ قيد الانتظار: ${dto.summary.totalStudentOutstanding}`,
    `- رصيد العمولات المؤكد غير الموزع: ${dto.summary.confirmedUndistributedCommission} جنيه`,
    `- عمولات طلبات قيد الاستلام: ${dto.summary.pendingCommission} جنيه`,
    `- عمولات موزعة سابقاً: ${dto.summary.creditedCommission} جنيه`,
    `- الرصيد النقدي في الحساب: ${dto.summary.cashBalance} جنيه`,
    `- المديونية المستحقة على طلبات المدرس: ${dto.summary.teacherOrderDebt} جنيه`
  );

  return lines.join('\n');
}

export function formatTeacherFinancialMessage(dto) {
  const lines = [
    dto.reportTitle,
    `الأستاذ: ${dto.teacherName}`,
    `تاريخ التقرير: ${dto.generatedAt}`,
    '',
    'أولاً: مستحقات المدرس (العمولات والحساب):',
    `- إجمالي العمولات المكتسبة: ${dto.owedToTeacher.totalCommissionEarned} جنيه`,
    `- إجمالي العمولات المؤكدة: ${dto.owedToTeacher.totalCommissionConfirmed} جنيه`,
    `- العمولات الموزعة للحساب: ${dto.owedToTeacher.totalCommissionDistributed} جنيه`,
    `- رصيد العمولات غير الموزع: ${dto.owedToTeacher.undistributedCommissionBalance} جنيه`,
    `- عمولات معلقة بانتظار الاستلام: ${dto.owedToTeacher.pendingCommission} جنيه`,
    `- الرصيد النقدي المنفصل: ${dto.owedToTeacher.cashAccountBalance} جنيه`,
    '',
    'ثانياً: المبالغ المستحقة على المدرس (طلبات المدرس):',
    `- إجمالي طلبات المدرس: ${dto.owedByTeacher.totalTeacherOrders} جنيه`,
    `- المسدد والموزع على الطلبات: ${dto.owedByTeacher.totalPaymentsAllocated} جنيه`,
    ...(Number(dto.owedByTeacher.unallocatedPayments) > 0
      ? [`- دفعات مستلمة غير موزعة بعد: ${dto.owedByTeacher.unallocatedPayments} جنيه`]
      : []),
    `- المتبقي المستحق على المدرس: ${dto.owedByTeacher.remainingOrderDebt} جنيه`,
    ...(Number(dto.owedByTeacher.recoveryDue) > 0
      ? [`- مبالغ مستحقة التسوية: ${dto.owedByTeacher.recoveryDue} جنيه`]
      : []),
    '',
    ...(dto.openOrders.length
      ? ['تفاصيل الطلبات المفتوحة:', ...dto.openOrders.map(o => `${o.orderNumber} | ${o.date} | الإجمالي ${o.total} | المسدد ${o.paid} | المتبقي ${o.remaining}`)]
      : ['لا توجد طلبات مفتوحة مستحقة السداد.']),
    ...(dto.extraOpenOrdersCount > 0 ? [`و${dto.extraOpenOrdersCount} طلبات أخرى ضمن الإجمالي.`] : []),
  ];

  return lines.join('\n');
}

export async function generateTeacherReport(db, teacherId, reportType = REPORT_TYPES.FINANCIAL, at = new Date().toISOString()) {
  need(!Number.isNaN(Date.parse(at)), 'INVALID_DATE');
  const type = String(reportType || REPORT_TYPES.FINANCIAL).toUpperCase();
  need(type === REPORT_TYPES.INVENTORY || type === REPORT_TYPES.FINANCIAL, 'INVALID_REPORT_TYPE', 422);

  if (type === REPORT_TYPES.INVENTORY) {
    const dto = await buildTeacherInventoryDto(db, teacherId, at);
    return { reportType: type, dto, message: formatTeacherInventoryMessage(dto), at };
  }
  const dto = await buildTeacherFinancialDto(db, teacherId, at);
  return { reportType: type, dto, message: formatTeacherFinancialMessage(dto), at };
}
