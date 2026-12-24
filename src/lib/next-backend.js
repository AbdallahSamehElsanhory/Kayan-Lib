import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import pg from 'pg';
import * as s from '../services.js';
import * as two from '../stage2.js';
import * as three from '../cancel.js';
import * as tg from '../telegram.js';
import * as admin from '../admin.js';
import * as reports from '../reports.js';
import { createSimpleReportPdf as renderSimpleReportPdf, createTeacherOrderPdf as renderTeacherOrderPdf, createStudentOrderPdf as renderStudentOrderPdf } from './pdf-report.js';

const { DATABASE_URL, SESSION_SECRET } = process.env;
if (!DATABASE_URL) throw new Error('DATABASE_URL is required');
if (!SESSION_SECRET || SESSION_SECRET.length < 32) throw new Error('SESSION_SECRET (32+ characters) is required');

export const pool = globalThis.__kayanPool ?? new pg.Pool({ connectionString: DATABASE_URL });
if (!globalThis.__kayanPool) globalThis.__kayanPool = pool;

const createSimpleReportPdf = async options => renderSimpleReportPdf({
  ...options,
  contact: options.contact ?? await admin.getOwnerContact(pool),
});

const createTeacherOrderPdf = async (order, contact) => renderTeacherOrderPdf(
  order,
  contact ?? await admin.getOwnerContact(pool)
);

const createStudentOrderPdf = async (order, contact) => renderStudentOrderPdf(
  order,
  contact ?? await admin.getOwnerContact(pool)
);

const sign = v => createHmac('sha256', SESSION_SECRET).update(v).digest('base64url');
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

const tries = globalThis.__kayanLoginTries ?? new Map();
if (!globalThis.__kayanLoginTries) globalThis.__kayanLoginTries = tries;
const WINDOW_MS = 15 * 60 * 1000;
const MAX_TRIES = 10;

function checkRateLimit(ip) {
  const now = Date.now();
  if (tries.size > 5000) for (const [k, v] of tries) if (now - v.at >= WINDOW_MS) tries.delete(k);
  const existing = tries.get(ip);
  const entry = existing && now - existing.at < WINDOW_MS ? existing : { at: now, count: 0 };
  if (++entry.count > MAX_TRIES) {
    tries.set(ip, entry);
    throw new s.AppError('LOGIN_RATE_LIMITED', 429);
  }
  tries.set(ip, entry);
}

async function login(body, ip) {
  checkRateLimit(ip ?? 'unknown');
  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!username || !password) throw new s.AppError('INVALID_CREDENTIALS', 401);
  const u = (await pool.query('SELECT * FROM users WHERE lower(username)=$1 AND is_active', [username])).rows[0];
  const ok = s.verifyPassword(password, u?.password_hash);
  if (!u || !ok) throw new s.AppError('INVALID_CREDENTIALS', 401);
  tries.delete(ip ?? 'unknown');
  const exp = Date.now() + 8 * 3600 * 1000;
  const tv = u.token_version ?? 1;
  const tokenBody = Buffer.from(JSON.stringify({ id: u.id, tv, exp })).toString('base64url');
  const token = `${tokenBody}.${sign(tokenBody)}`;
  return {
    token,
    role: u.role,
    user: { id: u.id, username: u.username, displayName: u.display_name || u.username, role: u.role, teacherId: u.teacher_id ?? null },
    expiresAt: new Date(exp).toISOString(),
  };
}

async function authenticate(request) {
  const authorization = request.headers.get('authorization') ?? '';
  let raw = '';
  if (authorization.toLowerCase().startsWith('bearer ')) raw = authorization.slice(7).trim();
  else {
    const cookie = request.headers.get('cookie') ?? '';
    const match = cookie.split(';').map(v => v.trim()).find(v => v.startsWith('kayan_session='));
    if (match) raw = decodeURIComponent(match.slice('kayan_session='.length));
  }
  const parts = raw.split('.');
  if (parts.length !== 2) throw new s.AppError('UNAUTHENTICATED', 401);
  const [body, mac] = parts;
  if (!body || !mac || !same(mac, sign(body))) throw new s.AppError('UNAUTHENTICATED', 401);
  let token;
  try { token = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); }
  catch { throw new s.AppError('UNAUTHENTICATED', 401); }
  if (!token || !token.id || !token.exp || token.exp <= Date.now()) throw new s.AppError('UNAUTHENTICATED', 401);
  const u = (await pool.query(
    'SELECT id, username, display_name, role, teacher_id, token_version FROM users WHERE id=$1 AND is_active',
    [token.id]
  )).rows[0];
  if (!u || (u.token_version ?? 1) !== (token.tv ?? 1)) throw new s.AppError('UNAUTHENTICATED', 401);
  return u;
}

function mapPgError(e) {
  if (e.code === 'P0001') return { status: 409, code: e.message };
  if (e.code === '23505') return { status: 409, code: 'DUPLICATE_RECORD' };
  if (e.code === '23503') return { status: 422, code: 'INVALID_REFERENCE' };
  if (e.code === '22P02') return { status: 422, code: 'INVALID_INPUT' };
  if (e.code === '23514') return { status: 422, code: 'CONSTRAINT_VIOLATION' };
  if (e.code === '42703' || e.code === '42P01') return { status: 503, code: 'DATABASE_MIGRATION_REQUIRED' };
  return null;
}

function rejectCrossSiteMutation(request, method) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return;
  const secFetchSite = request.headers.get('sec-fetch-site');
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'same-site') {
    throw new s.AppError('CSRF_REJECTED', 403);
  }
  const origin = request.headers.get('origin');
  if (!origin) return;
  let originUrl;
  try { originUrl = new URL(origin); } catch { throw new s.AppError('CSRF_REJECTED', 403); }
  const requestUrl = new URL(request.url);
  if (originUrl.protocol !== requestUrl.protocol || originUrl.host !== requestUrl.host) {
    throw new s.AppError('CSRF_REJECTED', 403);
  }
}

export async function handleApiRequest(request, pathParts) {
  const requestId = randomUUID();
  const method = request.method;
  rejectCrossSiteMutation(request, method);
  const apiPath = pathParts.join('/').replace(/\/+/g, '/').replace(/\/$/, '');
  const url = new URL(request.url);
  const query = url.searchParams;

  try {
    let body = {};
    if (method !== 'GET' && method !== 'HEAD') {
      const text = await request.text();
      if (text.length > 200000) throw new s.AppError('TOO_LARGE', 413);
      if (text.trim()) {
        try { body = JSON.parse(text); }
        catch { throw new s.AppError('BAD_JSON', 400); }
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new s.AppError('BAD_JSON', 400);
      }
    }

    if (method === 'POST' && apiPath === 'auth/login') {
      const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
      const data = await login(body, ip);
      return { status: 200, body: { data, meta: { requestId } }, setCookie: `kayan_session=${encodeURIComponent(data.token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=28800${process.env.NODE_ENV === 'production' ? '; Secure' : ''}` };
    }

    if (method === 'GET' && apiPath === 'health') {
      await pool.query('SELECT 1');
      return { status: 200, body: { data: { status: 'ok' } } };
    }

    const u = await authenticate(request);

    if (method === 'GET' && apiPath === 'auth/me') {
      return { status: 200, body: { data: { id: u.id, username: u.username, displayName: u.display_name || u.username, role: u.role, teacherId: u.teacher_id ?? null }, meta: { requestId } } };
    }
    if (method === 'POST' && apiPath === 'auth/logout') {
      await pool.query('UPDATE users SET token_version = token_version + 1, updated_at=now() WHERE id=$1', [u.id]);
      return { status: 200, body: { data: { loggedOut: true }, meta: { requestId } }, setCookie: 'kayan_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' };
    }
    if (method === 'POST' && apiPath === 'auth/change-password') {
      const data = await s.write(pool, request.headers.get('idempotency-key'), { apiPath, uid: u.id, b: body }, c => admin.changeOwnPassword(c, u.id, body, u.username));
      return { status: 200, body: { data, meta: { requestId } }, setCookie: 'kayan_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' };
    }

    if (method === 'POST' && apiPath === 'telegram/send-document') {
      s.ownerOnly(u.role);
      const report = await tg.preview(pool, body.teacherId, body.reportType || 'FINANCIAL');
      const rows = report.message.split('\n');
      const pdf = await createSimpleReportPdf({
        title: `تقرير ${body.reportType === 'INVENTORY' ? 'الجرد' : 'الحساب المالي'}`,
        subtitle: 'تقرير المدرس — نسخة مرسلة عبر تيليجرام',
        teacherName: report.dto.teacherName,
        period: `تاريخ الإصدار: ${new Date(report.at).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' })}`,
        rows,
        totals: [],
      });
      const filename = `teacher-${body.teacherId}-${String(body.reportType || 'FINANCIAL').toLowerCase()}.pdf`;
      const result = await tg.sendTelegramDocument(pool, pdf, filename,
        `تقرير ${body.reportType === 'INVENTORY' ? 'الجرد' : 'الحساب المالي'} الخاص بالأستاذ ${report.dto.teacherName}`,
        u.username, body.teacherId);
      return { status: 200, body: { data: result, meta: { requestId } } };
    }

    if (apiPath.startsWith('telegram/')) {
      const data = await tg.telegramRoute(pool, method, apiPath, query, body, u);
      return { status: 200, body: { data, meta: { requestId } } };
    }

    if (method === 'GET' && apiPath === 'dashboard/summary') return { status: 200, body: { data: await reports.dashboardSummary(pool, u), meta: { requestId } } };
    if (method === 'GET' && apiPath === 'search') return { status: 200, body: { data: await reports.globalSearch(pool, query, u), meta: { requestId } } };

    let m;
    if (method === 'GET' && (m = apiPath.match(/^reports\/([a-z-]+)\/export$/))) {
      s.staffOrOwner(u.role);
      const rep = await reports.runReport(pool, m[1], query);
      return { status: 200, body: reports.toCsv(rep), csv: true, filename: `${m[1]}.csv`, requestId };
    }
    if (method === 'GET' && (m = apiPath.match(/^reports\/([a-z-]+)$/))) {
      s.staffOrOwner(u.role);
      return { status: 200, body: { data: await reports.runReport(pool, m[1], query), meta: { requestId } } };
    }
    if (method === 'GET' && (m = apiPath.match(/^reports\/([a-z-]+)\/pdf$/))) {
      s.staffOrOwner(u.role);
      const rep = await reports.runReport(pool, m[1], query);
      const pdf = await createSimpleReportPdf({
        title: rep.columns?.map(([, label]) => label).join(' - ') || m[1],
        subtitle: 'تقرير مكتبة كيان',
        teacherName: query.get('teacherId') ? (await oneTeacherName(query.get('teacherId'))) : null,
        period: periodLabel(query),
        rows: rep.rows.map(r => rep.columns.map(([key, label]) => `${label}: ${r[key] ?? '—'}`).join('  |  ')),
        totals: [],
      });
      return { status: 200, body: pdf, pdf: true, filename: `${m[1]}.pdf`, requestId };
    }
    if (method === 'GET' && (m = apiPath.match(/^teacher-orders\/(\d+)\/pdf$/))) {
      const detail = await s.getTeacherOrderDetail(pool, m[1], u);
      const pdf = await createTeacherOrderPdf(detail);
      return { status: 200, body: pdf, pdf: true, filename: `${detail.invoice_number || `TO-${m[1]}`}.pdf`, requestId };
    }
    if (method === 'GET' && (m = apiPath.match(/^student-orders\/(\d+)\/pdf$/))) {
      const detail = await two.getStudentOrderDetail(pool, m[1], u);
      const pdf = await createStudentOrderPdf(detail);
      return { status: 200, body: pdf, pdf: true, filename: `${detail.invoice_number || `SO-${m[1]}`}.pdf`, requestId };
    }

    if (method === 'GET' && (m = apiPath.match(/^teachers\/(\d+)\/account\/transactions(?:\/(export|pdf))?$/))) {
      const teacherId = s.id(m[1]);
      const transactions = await two.listTeacherAccountLedger(pool, teacherId, query, u);
      const period = periodLabel(query);
      if (m[2] === 'export') {
        const csv = reports.toCsv({
          columns: [['eventId', 'م'], ['occurredAt', 'التاريخ'], ['eventType', 'العملية'], ['amount', 'المبلغ'], ['cashEffect', 'أثر الرصيد النقدي'], ['debtEffect', 'أثر الدين'], ['notes', 'التفاصيل'], ['reference', 'المرجع']],
          rows: transactions,
        });
        return { status: 200, body: csv, csv: true, filename: `teacher-${teacherId}-account.csv`, requestId };
      }
      if (m[2] === 'pdf') {
        const teacherName = await oneTeacherName(teacherId);
        const cashChange = transactions.reduce((sum, row) => sum + Number(row.cashEffect || 0), 0);
        const debtChange = transactions.reduce((sum, row) => sum + Number(row.debtEffect || 0), 0);
        const pdf = await createSimpleReportPdf({
          title: 'كشف حساب المدرس', subtitle: 'كشف تفصيلي لحركات الحساب النقدي', teacherName, period,
          rows: transactions.map(x => `${new Date(x.occurredAt).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' })} | ${x.eventType} | ${x.amount} ج.م | رصيد ${x.cashEffect} | دين ${x.debtEffect} | ${x.notes || '—'}`),
          totals: [`صافي تغير الرصيد النقدي: ${cashChange.toFixed(2)} ج.م`, `صافي تغير الدين المسجل: ${debtChange.toFixed(2)} ج.م`],
        });
        return { status: 200, body: pdf, pdf: true, filename: `teacher-${teacherId}-account.pdf`, requestId };
      }
      return { status: 200, body: { data: transactions, meta: { requestId } } };
    }

    async function oneTeacherName(idValue) {
      const row = await pool.query('SELECT name FROM teachers WHERE id=$1', [s.id(idValue)]);
      return row.rows[0]?.name || null;
    }

    function periodLabel(q) {
      const from = q.get('fromDate');
      const to = q.get('toDate');
      if (from || to) return `الفترة: ${from || '—'} إلى ${to || '—'}`;
      return 'جميع السجلات المسجلة';
    }

    async function teacherOrdersReport(unpaidOnly = false) {
      s.staffOrOwner(u.role);
      const conds = [];
      const params = [];
      if (u.role === 'TEACHER') {
        params.push(s.id(u.teacher_id));
        conds.push(`teacher_id=$${params.length}`);
      } else if (query.get('teacherId')) {
        params.push(s.id(query.get('teacherId')));
        conds.push(`teacher_id=$${params.length}`);
      }
      if (query.get('fromDate')) { params.push(s.optDate(query.get('fromDate'))); conds.push(`created_at >= $${params.length}::date`); }
      if (query.get('toDate')) { params.push(s.optDate(query.get('toDate'))); conds.push(`created_at < ($${params.length}::date + 1)`); }
      if (unpaidOnly) conds.push("status <> 'CANCELLED' AND payment_status IN ('UNPAID','PARTIAL')");
      const result = await pool.query(
        `SELECT order_id, order_number, invoice_number, teacher_name, created_at, total, paid, outstanding, payment_status, delivery_status
         FROM v_teacher_orders ${conds.length ? `WHERE ${conds.join(' AND ')}` : ''} ORDER BY created_at, order_id LIMIT 2000`, params
      );
      return result.rows;
    }

    async function teacherReportData(teacherId, reportType) {
      const tid = s.id(teacherId);
      const type = String(reportType).toUpperCase();
      if (type === 'FINANCIAL' || type === 'INVENTORY') {
        const report = await tg.preview(pool, tid, type);
        return {
          title: type === 'INVENTORY' ? 'تقرير جرد المدرس' : 'التقرير المالي للمدرس',
          teacherName: report.dto.teacherName,
          columns: [['detail', 'التفاصيل']],
          rows: report.message.split('\n').map(detail => ({ detail })),
        };
      }
      const params = [tid];
      const dateFilter = column => {
        const conditions = [];
        if (query.get('fromDate')) { params.push(s.optDate(query.get('fromDate'))); conditions.push(`${column} >= $${params.length}::date`); }
        if (query.get('toDate')) { params.push(s.optDate(query.get('toDate'))); conditions.push(`${column} < ($${params.length}::date + 1)`); }
        return conditions.length ? ` AND ${conditions.join(' AND ')}` : '';
      };
      const teacherName = await oneTeacherName(tid);
      if (type === 'ORDERS') {
        const rows = (await pool.query(
          `SELECT v.order_id, v.order_number, v.created_at, v.total, v.paid, v.outstanding,
                  v.payment_status, v.delivery_status,
                  coalesce(sum(i.quantity), 0)::int AS quantity,
                  coalesce(string_agg(b.title || ' × ' || i.quantity || ' @ ' || i.unit_price, '؛ ' ORDER BY i.id), '—') AS items
           FROM v_teacher_orders v
           LEFT JOIN teacher_order_items i ON i.teacher_order_id=v.order_id
           LEFT JOIN books b ON b.id=i.book_id
           WHERE v.teacher_id=$1${dateFilter('v.created_at')}
           GROUP BY v.order_id, v.order_number, v.created_at, v.total, v.paid, v.outstanding, v.payment_status, v.delivery_status
           ORDER BY v.created_at, v.order_id`, params
        )).rows;
        return { title: 'تقرير طلبات المدرس', teacherName, columns: [
          ['order_number', 'رقم الطلب'], ['created_at', 'التاريخ'], ['items', 'المذكرات والكميات'], ['quantity', 'إجمالي الكمية'],
          ['total', 'الإجمالي'], ['paid', 'المدفوع'], ['outstanding', 'المتبقي'], ['payment_status', 'حالة الدفع'], ['delivery_status', 'حالة التسليم'],
        ], rows };
      }
      if (type === 'COMMISSIONS') {
        const rows = (await pool.query(
          `SELECT book_title, student_order_number, student_name, quantity, net, status, created_at
           FROM v_commissions WHERE teacher_id=$1${dateFilter('created_at')} ORDER BY id`, params
        )).rows;
        return { title: 'تقرير عمولات المدرس', teacherName, columns: [
            ['book_title', 'المذكرة'], ['student_order_number', 'طلب الطالب'], ['student_name', 'الطالب'], ['quantity', 'الكمية'], ['net', 'العمولة'], ['status', 'الحالة'], ['created_at', 'التاريخ'],
        ], rows };
      }
      if (type === 'ACCOUNT') {
        const rows = await two.listTeacherAccountLedger(pool, tid, query, u);
        return { title: 'كشف حساب المدرس', teacherName, columns: [
          ['occurredAt', 'التاريخ'], ['eventType', 'العملية'], ['amount', 'المبلغ'], ['cashEffect', 'أثر الرصيد النقدي'], ['debtEffect', 'أثر الدين'], ['notes', 'التفاصيل'], ['reference', 'المرجع'],
        ], rows };
      }
      throw new s.AppError('REPORT_NOT_FOUND', 404);
    }

    if ((method === 'GET' || method === 'POST') && (m = apiPath.match(/^teachers\/(\d+)\/reports\/(financial|inventory|orders|commissions|account)\/(pdf|export|telegram)$/))) {
      const teacherId = s.id(m[1]);
      if (u.role === 'TEACHER') {
        if (String(u.teacher_id) !== String(teacherId)) throw new s.AppError('FORBIDDEN', 403);
        if (m[3] === 'telegram') throw new s.AppError('FORBIDDEN', 403);
      } else if (m[3] === 'telegram') s.ownerOnly(u.role);
      else s.staffOrOwner(u.role);
      if (m[3] === 'telegram' && method !== 'POST') throw new s.AppError('METHOD_NOT_ALLOWED', 405);
      if (m[3] !== 'telegram' && method !== 'GET') throw new s.AppError('METHOD_NOT_ALLOWED', 405);
      const report = await teacherReportData(teacherId, m[2]);
      if (m[3] === 'export') {
        const csv = reports.toCsv({ columns: report.columns, rows: report.rows });
        return { status: 200, body: csv, csv: true, filename: `teacher-${teacherId}-${m[2]}.csv`, requestId };
      }
      const lines = report.rows.map(row => report.columns.map(([key, label]) => `${label}: ${row[key] ?? '—'}`).join(' | '));
      const totals = [`عدد السجلات: ${report.rows.length}`];
      const sumFields = m[2] === 'orders'
        ? [['total', 'إجمالي الطلبات'], ['paid', 'إجمالي المسدد'], ['outstanding', 'إجمالي المتبقي']]
        : m[2] === 'commissions'
          ? [['quantity', 'إجمالي الكميات'], ['net', 'صافي العمولات']]
          : m[2] === 'account'
            ? [['cashEffect', 'صافي تغير الرصيد النقدي'], ['debtEffect', 'صافي تغير الدين']]
            : [];
      for (const [field, label] of sumFields) {
        const sum = report.rows.reduce((value, row) => value + Number(row[field] || 0), 0);
        totals.push(`${label}: ${field === 'quantity' ? sum.toFixed(0) : `${sum.toFixed(2)} ج.م`}`);
      }
      const pdf = await createSimpleReportPdf({
        title: report.title, subtitle: 'مكتبة كيان', teacherName: report.teacherName,
        period: periodLabel(query), rows: lines, totals,
      });
      const filename = `teacher-${teacherId}-${m[2]}.pdf`;
      if (m[3] === 'telegram') {
        const title = report.title;
        const sent = await tg.sendTelegramDocument(pool, pdf, filename, `${title} الخاص بالأستاذ ${report.teacherName}`, u.username, teacherId);
        return { status: 200, body: { data: sent, meta: { requestId } } };
      }
      return { status: 200, body: pdf, pdf: true, filename, requestId };
    }

    if (method === 'GET' && (m = apiPath.match(/^teacher-orders\/report\/(all|unpaid)\/(pdf|export)$/))) {
      const unpaid = m[1] === 'unpaid';
      const rows = await teacherOrdersReport(unpaid);
      const sums = rows.reduce((acc, row) => ({
        total: acc.total + Number(row.total || 0),
        paid: acc.paid + Number(row.paid || 0),
        outstanding: acc.outstanding + Number(row.outstanding || 0),
      }), { total: 0, paid: 0, outstanding: 0 });
      const columns = [
        ['order_number', 'رقم الطلب'], ['teacher_name', 'المدرس'], ['created_at', 'التاريخ'],
        ['total', 'الإجمالي'], ['paid', 'المدفوع'], ['outstanding', 'المتبقي'],
        ['payment_status', 'حالة الدفع'], ['delivery_status', 'حالة التسليم'],
      ];
      if (m[2] === 'export') {
        return { status: 200, body: reports.toCsv({ columns, rows }), csv: true, filename: `teacher-orders-${m[1]}.csv`, requestId };
      }
      const teacherId = query.get('teacherId');
      const teacherName = teacherId ? await oneTeacherName(teacherId) : null;
      const pdf = await createSimpleReportPdf({
        title: unpaid ? 'تقرير طلبات المدرسين غير المسددة' : 'تقرير طلبات المدرسين',
        subtitle: 'مكتبة كيان', teacherName, period: periodLabel(query),
        rows: rows.map(row => `${row.order_number} | ${row.teacher_name} | ${new Date(row.created_at).toLocaleDateString('ar-EG', { timeZone: 'Africa/Cairo' })} | الإجمالي ${row.total} | المدفوع ${row.paid} | المتبقي ${row.outstanding} | ${row.payment_status}`),
        totals: [`عدد الطلبات: ${rows.length}`, `الإجمالي: ${sums.total.toFixed(2)} ج.م`, `المدفوع: ${sums.paid.toFixed(2)} ج.م`, `المطلوب: ${sums.outstanding.toFixed(2)} ج.م`],
      });
      return { status: 200, body: pdf, pdf: true, filename: `teacher-orders-${m[1]}.pdf`, requestId };
    }

    if (method === 'POST' && apiPath === 'teacher-orders/report/unpaid/telegram') {
      s.ownerOnly(u.role);
      const rows = await teacherOrdersReport(true);
      const sums = rows.reduce((acc, row) => ({
        total: acc.total + Number(row.total || 0),
        paid: acc.paid + Number(row.paid || 0),
        outstanding: acc.outstanding + Number(row.outstanding || 0),
      }), { total: 0, paid: 0, outstanding: 0 });
      const pdf = await createSimpleReportPdf({
        title: 'تقرير طلبات المدرسين غير المسددة', subtitle: 'مكتبة كيان',
        period: periodLabel(query),
        rows: rows.map(row => `${row.order_number} | ${row.teacher_name} | الإجمالي ${row.total} | المدفوع ${row.paid} | المطلوب ${row.outstanding}`),
        totals: [`عدد الطلبات: ${rows.length}`, `الإجمالي: ${sums.total.toFixed(2)} ج.م`, `المدفوع: ${sums.paid.toFixed(2)} ج.م`, `المطلوب: ${sums.outstanding.toFixed(2)} ج.م`],
      });
      const sent = await tg.sendTelegramDocument(pool, pdf, 'teacher-orders-unpaid.pdf', 'تقرير الطلبات غير المسددة للمدرسين — تفاصيل الإجمالي والمدفوع والمطلوب.', u.username, null);
      return { status: 200, body: { data: sent, meta: { requestId } } };
    }

    async function sendTeacherOrderInvoice(orderId, actor, retry = false) {
      const claim = await pool.query(
        `UPDATE teacher_orders SET telegram_notification_attempted_at=now(), telegram_notification_error=NULL
         WHERE id=$1 AND ($2::boolean OR telegram_notification_attempted_at IS NULL)
         RETURNING id`, [s.id(orderId), retry]
      );
      if (!claim.rowCount) {
        const status = (await pool.query('SELECT telegram_notification_sent_at FROM teacher_orders WHERE id=$1', [s.id(orderId)])).rows[0];
        return { sent: Boolean(status?.telegram_notification_sent_at), alreadyAttempted: true };
      }
      try {
        const detail = await s.getTeacherOrderDetail(pool, orderId, actor);
        const pdf = await createTeacherOrderPdf(detail);
        const result = await tg.sendTelegramDocument(pool, pdf, `${detail.invoice_number || `TO-${orderId}`}.pdf`,
          `طلب مدرس جديد — الأستاذ ${detail.teacher_name} — تمت إضافة المبلغ المستحق إلى حساب المدرس.`, actor.username, detail.teacher_id);
        await pool.query('UPDATE teacher_orders SET telegram_notification_sent_at=now(), telegram_notification_error=NULL WHERE id=$1', [orderId]);
        return result;
      } catch (e) {
        const code = e.code || 'TELEGRAM_SEND_FAILED';
        await pool.query('UPDATE teacher_orders SET telegram_notification_error=$2 WHERE id=$1', [orderId, code]);
        return { sent: false, code };
      }
    }

    if (method === 'GET' && apiPath === 'audit-logs') {
      const { rows, meta } = await admin.listAuditLogs(pool, query, u.role);
      return { status: 200, body: { data: rows, meta: { ...meta, requestId } } };
    }
    if (method === 'GET' && apiPath === 'owner-contact') return { status: 200, body: { data: await admin.getOwnerContact(pool), meta: { requestId } } };
    if (method === 'GET' && apiPath === 'settings') return { status: 200, body: { data: await admin.getSettings(pool, u.role), meta: { requestId } } };
    if (method === 'GET' && apiPath === 'student-order-pricing') {
      s.staffOrOwner(u.role);
      const setting = await s.one(pool, "SELECT value FROM settings WHERE key='free_print_unit_price'");
      return { status: 200, body: { data: { freePrintUnitPrice: setting?.value || null }, meta: { requestId } } };
    }
    if (method === 'GET' && apiPath === 'student-order-catalog/external') {
      s.staffOrOwner(u.role);
      return { status: 200, body: { data: await two.listStudentOrderExternalBooks(pool, query), meta: { requestId } } };
    }
    if (method === 'GET' && apiPath === 'student-order-catalog/teacher-booklet-grades') {
      s.staffOrOwner(u.role);
      return { status: 200, body: { data: await two.listStudentOrderTeacherBookletGrades(pool, query.get('teacherId')), meta: { requestId } } };
    }
    if (method === 'GET' && apiPath === 'student-order-catalog/teacher-booklets') {
      s.staffOrOwner(u.role);
      return { status: 200, body: { data: await two.listStudentOrderTeacherBooklets(pool, query.get('teacherId'), query.get('stage'), query.get('grade')), meta: { requestId } } };
    }
    if ((method === 'PATCH' || method === 'POST') && apiPath === 'settings') {
      const c = await pool.connect();
      try { await c.query('BEGIN'); const data = await admin.updateSettings(c, body, u.username, u.role); await c.query('COMMIT'); return { status: 200, body: { data, meta: { requestId } } }; }
      catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    }

    if (method === 'GET' && apiPath === 'users') {
      s.ownerOnly(u.role);
      return { status: 200, body: { data: await admin.listUsers(pool), meta: { requestId } } };
    }
    if (method === 'POST' && apiPath === 'users') {
      const data = await s.write(pool, request.headers.get('idempotency-key'), { apiPath, b: body }, c => admin.createUser(c, body, u.username, u.role));
      return { status: 201, body: { data, meta: { requestId } } };
    }
    if (method === 'PATCH' && (m = apiPath.match(/^users\/(\d+)$/))) {
      const c = await pool.connect();
      try { await c.query('BEGIN'); const data = await admin.updateUser(c, m[1], body, u.username, u.role); await c.query('COMMIT'); return { status: 200, body: { data, meta: { requestId } } }; }
      catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    }
    if (method === 'POST' && (m = apiPath.match(/^users\/(\d+)\/(deactivate|reactivate|reset-password)$/))) {
      const data = await s.write(pool, request.headers.get('idempotency-key') ?? randomUUID(), { apiPath, b: body, uid: u.id }, c => {
        if (m[2] === 'deactivate') return admin.setUserActive(c, m[1], false, u.username, u.role, u.id);
        if (m[2] === 'reactivate') return admin.setUserActive(c, m[1], true, u.username, u.role, u.id);
        return admin.resetUserPassword(c, m[1], body, u.username, u.role);
      });
      return { status: 200, body: { data, meta: { requestId } } };
    }

    if (method === 'GET' && apiPath === 'teachers') { const { rows, meta } = await s.listTeachers(pool, query, u); return { status: 200, body: { data: rows, meta: { ...meta, requestId } } }; }
    if (method === 'GET' && (m = apiPath.match(/^teachers\/(\d+)$/))) return { status: 200, body: { data: await s.getTeacherDetail(pool, m[1], u), meta: { requestId } } };
    if (method === 'DELETE' && (m = apiPath.match(/^teachers\/(\d+)$/))) {
      const c = await pool.connect();
      try { await c.query('BEGIN'); const data = await s.deleteTeacher(c, m[1], u.username, u.role); await c.query('COMMIT'); return { status: 200, body: { data, meta: { requestId } } }; }
      catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    }
    if (method === 'PATCH' && (m = apiPath.match(/^teachers\/(\d+)$/))) {
      const c = await pool.connect();
      try { await c.query('BEGIN'); const data = await s.updateTeacher(c, m[1], body, u.username, u.role); await c.query('COMMIT'); return { status: 200, body: { data, meta: { requestId } } }; }
      catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    }
    if (method === 'POST' && (m = apiPath.match(/^teachers\/(\d+)\/(deactivate|reactivate)$/))) {
      const c = await pool.connect();
      try { await c.query('BEGIN'); const data = await s.setTeacherActive(c, m[1], m[2] === 'reactivate', u.username, u.role); await c.query('COMMIT'); return { status: 200, body: { data, meta: { requestId } } }; }
      catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    }
    if (method === 'GET' && (m = apiPath.match(/^teachers\/(\d+)\/books$/))) { s.staffOrOwner(u.role); return { status: 200, body: { data: await s.listTeacherBooks(pool, m[1]), meta: { requestId } } }; }
    if (method === 'POST' && (m = apiPath.match(/^teachers\/(\d+)\/books$/))) {
      s.staffOrOwner(u.role); const c = await pool.connect();
      try { await c.query('BEGIN'); const data = await s.upsertTeacherBook(c, m[1], body, u.username); await c.query('COMMIT'); return { status: 201, body: { data, meta: { requestId } } }; }
      catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    }
    if (method === 'DELETE' && (m = apiPath.match(/^teachers\/(\d+)\/books\/(\d+)$/))) {
      s.staffOrOwner(u.role); const c = await pool.connect();
      try { await c.query('BEGIN'); const data = await s.deleteTeacherBook(c, m[1], m[2], u.username); await c.query('COMMIT'); return { status: 200, body: { data, meta: { requestId } } }; }
      catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    }
    if (method === 'DELETE' && (m = apiPath.match(/^teachers\/(\d+)\/books\/(\d+)\/delete$/))) {
      const c = await pool.connect();
      try { await c.query('BEGIN'); const data = await s.deleteTeacherBooklet(c, m[1], m[2], u.username, u.role); await c.query('COMMIT'); return { status: 200, body: { data, meta: { requestId } } }; }
      catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    }
    if (method === 'GET' && (m = apiPath.match(/^teachers\/(\d+)\/commission-summary$/))) {
      const data = await two.getTeacherCommissionSummary(pool, m[1], u);
      return { status: 200, body: { data, meta: { requestId } } };
    }
    if (method === 'GET' && (m = apiPath.match(/^teachers\/(\d+)\/account$/))) return { status: 200, body: { data: await two.getTeacherAccountSummary(pool, m[1], u), meta: { requestId } } };

    if (method === 'GET' && apiPath === 'books') { const { rows, meta } = await s.listBooks(pool, query, u); return { status: 200, body: { data: rows, meta: { ...meta, requestId } } }; }
    if (method === 'GET' && (m = apiPath.match(/^books\/(\d+)$/))) return { status: 200, body: { data: await s.getBook(pool, m[1], u), meta: { requestId } } };
    if (method === 'PATCH' && (m = apiPath.match(/^books\/(\d+)$/))) {
      const c = await pool.connect(); try { await c.query('BEGIN'); const data = await s.updateBook(c, m[1], body, u.username, u.role); await c.query('COMMIT'); return { status: 200, body: { data, meta: { requestId } } }; }
      catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    }
    if (method === 'PATCH' && (m = apiPath.match(/^books\/(\d+)\/pricing$/))) {
      const c = await pool.connect(); try { await c.query('BEGIN'); const data = await s.updateBookPricing(c, m[1], body, u.username, u.role); await c.query('COMMIT'); return { status: 200, body: { data, meta: { requestId } } }; }
      catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    }
    if (method === 'POST' && (m = apiPath.match(/^books\/(\d+)\/assign-owner$/))) {
      const c = await pool.connect(); try { await c.query('BEGIN'); const data = await s.assignBookOwner(c, m[1], body, u.username, u.role); await c.query('COMMIT'); return { status: 200, body: { data, meta: { requestId } } }; }
      catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    }
    if (method === 'POST' && (m = apiPath.match(/^books\/(\d+)\/(deactivate|reactivate)$/))) {
      const c = await pool.connect(); try { await c.query('BEGIN'); const data = await s.setBookActive(c, m[1], m[2] === 'reactivate', u.username, u.role); await c.query('COMMIT'); return { status: 200, body: { data, meta: { requestId } } }; }
      catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    }

    if (method === 'GET' && apiPath === 'teacher-orders') { const { rows, meta } = await s.listTeacherOrders(pool, query, u); return { status: 200, body: { data: rows, meta: { ...meta, requestId } } }; }
    if (method === 'GET' && (m = apiPath.match(/^teacher-orders\/(\d+)$/))) return { status: 200, body: { data: await s.getTeacherOrderDetail(pool, m[1], u), meta: { requestId } } };
    if (method === 'GET' && apiPath === 'teacher-payments') { const { rows, meta } = await s.listTeacherPayments(pool, query, u); return { status: 200, body: { data: rows, meta: { ...meta, requestId } } }; }
    if (method === 'GET' && (m = apiPath.match(/^teacher-payments\/(\d+)$/))) return { status: 200, body: { data: await s.getTeacherPaymentDetail(pool, m[1], u), meta: { requestId } } };

    if (method === 'GET' && apiPath === 'student-orders') { const { rows, meta } = await two.listStudentOrders(pool, query, u); return { status: 200, body: { data: rows, meta: { ...meta, requestId } } }; }
    if (method === 'GET' && (m = apiPath.match(/^student-orders\/(\d+)$/))) return { status: 200, body: { data: await two.getStudentOrderDetail(pool, m[1], u), meta: { requestId } } };
    if (method === 'PATCH' && (m = apiPath.match(/^student-orders\/(\d+)$/))) {
      const c = await pool.connect(); try { await c.query('BEGIN'); const data = await two.updateStudentOrder(c, m[1], body, u.username, u.role); await c.query('COMMIT'); return { status: 200, body: { data, meta: { requestId } } }; }
      catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    }

    if (method === 'GET' && apiPath === 'teacher-commissions/aggregated') { const { rows } = await two.listAggregatedCommissions(pool, query, u); return { status: 200, body: { data: rows, meta: { requestId } } }; }
    if (method === 'GET' && apiPath === 'teacher-commissions/book-details') return { status: 200, body: { data: await two.getBookCommissionDetails(pool, query.get('teacherId'), query.get('bookId'), u), meta: { requestId } } };
    if (method === 'GET' && apiPath === 'teacher-commissions') { const { rows, meta } = await two.listCommissions(pool, query, u); return { status: 200, body: { data: rows, meta: { ...meta, requestId } } }; }
    if (method === 'GET' && (m = apiPath.match(/^teacher-commissions\/(\d+)$/))) return { status: 200, body: { data: await two.getCommissionDetail(pool, m[1], u), meta: { requestId } } };
    if (method === 'GET' && apiPath === 'recoveries') {
      const cond = u.role === 'TEACHER' ? 'AND teacher_id = $1' : ''; const params = u.role === 'TEACHER' ? [s.id(u.teacher_id)] : [];
      const rows = (await pool.query(`SELECT * FROM v_recoveries WHERE due > 0 ${cond} ORDER BY id`, params)).rows;
      return { status: 200, body: { data: rows, meta: { requestId } } };
    }
    if (method === 'GET' && apiPath === 'account-transactions') {
      const conds = [`x.transaction_type <> 'TEACHER_PAYMENT'`]; const params = [];
      if (u.role === 'TEACHER') { params.push(s.id(u.teacher_id)); conds.push(`a.teacher_id = $${params.length}`); }
      else if (query.get('teacherId')) { params.push(s.id(query.get('teacherId'))); conds.push(`a.teacher_id = $${params.length}`); }
      if (query.get('type')) { params.push(query.get('type')); conds.push(`x.transaction_type = $${params.length}`); }
      const rows = (await pool.query(`SELECT x.*, t.name AS teacher, EXISTS (SELECT 1 FROM account_transactions r WHERE r.reverses_transaction_id = x.id AND r.transaction_type IN ('DEPOSIT','WITHDRAWAL')) AS is_reversed FROM account_transactions x JOIN teacher_accounts a ON a.id=x.account_id JOIN teachers t ON t.id=a.teacher_id WHERE ${conds.join(' AND ')} ORDER BY x.id DESC LIMIT 200`, params)).rows;
      return { status: 200, body: { data: rows, meta: { requestId } } };
    }

    const posts = {
      teachers: s.createTeacher, books: s.createBook, 'teacher-orders': s.createTeacherOrder,
      'teacher-payments': s.recordPayment, 'student-orders': two.createStudentOrder,
      'student-orders/receive': two.receiveStudentOrder, 'student-payments': two.payStudent,
      'student-deliveries': two.deliver, deposits: two.deposit, withdrawals: two.withdraw,
      'commission-credits': two.creditCommission, 'teacher-commissions/bulk-credit': two.bulkCreditCommissions,
      'teacher-commissions/distribute-book': two.distributeBookCommissions,
      'recovery-settlements': tg.settleRecovery, 'student-cancellations': three.cancelStudentOrder,
      'student-refunds': three.refundStudent, 'teacher-order-cancellations': three.cancelTeacherOrder,
    };

    let fn = null;
    if (method === 'POST') {
      if ((m = apiPath.match(/^teacher-orders\/(\d+)\/notify$/))) {
        s.ownerOnly(u.role);
        const data = await sendTeacherOrderInvoice(m[1], u, true);
        return { status: 200, body: { data, meta: { requestId } } };
      }
      else if ((m = apiPath.match(/^teachers\/(\d+)\/settle-debt$/))) fn = (c, b, user, role) => s.settleTeacherDebtFromBalance(c, m[1], b, user, role);
      else if ((m = apiPath.match(/^teacher-orders\/(\d+)\/pay$/))) fn = (c, b, user, role) => s.recordTeacherOrderPayment(c, m[1], b, user, role);
      else if ((m = apiPath.match(/^teacher-orders\/(\d+)\/deliver$/))) fn = (c, b, user, role) => s.deliverTeacherOrder(c, m[1], b, user, role);
      else if ((m = apiPath.match(/^teacher-payments\/(\d+)\/allocations$/))) fn = (c, b, user, role) => s.allocate(c, m[1], b, user, role);
      else if ((m = apiPath.match(/^teacher-payments\/(\d+)\/allocations\/(\d+)\/reverse$/))) fn = (c, b, user, role) => s.reverseAllocation(c, m[1], m[2], b, user, role);
      else if ((m = apiPath.match(/^account-transactions\/(\d+)\/reverse$/))) fn = (c, b, user, role) => two.reverseAccountTransaction(c, m[1], b, user, role);
      else if ((m = apiPath.match(/^teacher-orders\/(\d+)\/cancel$/))) fn = (c, b, user, role) => three.cancelTeacherOrder(c, { ...b, orderId: m[1] }, user, role);
      else if ((m = apiPath.match(/^student-orders\/(\d+)\/receive$/))) fn = (c, b, user, role) => two.receiveStudentOrder(c, { ...b, orderId: m[1] }, user, role);
      else if ((m = apiPath.match(/^student-orders\/(\d+)\/pay$/))) fn = (c, b, user, role) => two.payStudent(c, { ...b, orderId: m[1] }, user, role);
      else if ((m = apiPath.match(/^student-orders\/(\d+)\/deliver$/))) fn = (c, b, user, role) => two.deliver(c, { ...b, orderId: m[1] }, user, role);
      else if ((m = apiPath.match(/^teacher-commissions\/(\d+)\/credit$/))) fn = (c, b, user, role) => two.creditCommission(c, { ...b, commissionId: m[1] }, user, role);
      else if (Object.hasOwn(posts, apiPath)) fn = posts[apiPath];
    }

    if (!fn) throw new s.AppError('NOT_FOUND', 404);
    let data = await s.write(pool, request.headers.get('idempotency-key'), { apiPath, b: body, uid: u.id }, c => fn(c, body, u.username, u.role, u.teacher_id));
    if (method === 'POST' && apiPath === 'teacher-orders' && data?.order_id) {
      const notification = await sendTeacherOrderInvoice(data.order_id, u);
      data = { ...data, notification };
    }
    return { status: 201, body: { data, meta: { requestId } } };
  } catch (e) {
    const mapped = mapPgError(e);
    const status = e instanceof s.AppError ? e.status : mapped ? mapped.status : 500;
    const code = e instanceof s.AppError ? e.code : mapped ? mapped.code : 'INTERNAL_ERROR';
    return { status, body: { error: { code, requestId } } };
  }
}
