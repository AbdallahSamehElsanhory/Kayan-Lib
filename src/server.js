import http from 'node:http';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import * as s from './services.js';
import * as two from './stage2.js';
import * as three from './cancel.js';
import * as tg from './telegram.js';
import * as admin from './admin.js';
import * as reports from './reports.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(__dirname, '../public');

const { DATABASE_URL, SESSION_SECRET, PORT = 3000 } = process.env;
if (!DATABASE_URL || !SESSION_SECRET || SESSION_SECRET.length < 32) {
  console.error('\nConfiguration error: DATABASE_URL and SESSION_SECRET (32+ characters) are required.');
  console.error('Copy .env.example to .env and fill in the required values, then run: npm run dev\n');
  process.exit(1);
}

export const pool = new pg.Pool({ connectionString: DATABASE_URL });

const sign = v => createHmac('sha256', SESSION_SECRET).update(v).digest('base64url');
const same = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
};

// In-memory login rate limiter with periodic cleanup
const tries = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_TRIES = 10;

function checkRateLimit(ip) {
  const now = Date.now();
  if (tries.size > 5000) {
    for (const [k, v] of tries) {
      if (now - v.at >= WINDOW_MS) tries.delete(k);
    }
  }
  const existing = tries.get(ip);
  const entry = existing && now - existing.at < WINDOW_MS ? existing : { at: now, count: 0 };
  if (++entry.count > MAX_TRIES) {
    tries.set(ip, entry);
    throw new s.AppError('LOGIN_RATE_LIMITED', 429);
  }
  tries.set(ip, entry);
}

async function login(b, ip) {
  checkRateLimit(ip ?? 'unknown');
  const username = typeof b.username === 'string' ? b.username.trim().toLowerCase() : '';
  const password = typeof b.password === 'string' ? b.password : '';
  if (!username || !password) throw new s.AppError('INVALID_CREDENTIALS', 401);
  const u = (await pool.query('SELECT * FROM users WHERE lower(username)=$1 AND is_active', [username])).rows[0];
  const ok = s.verifyPassword(password, u?.password_hash);
  if (!u || !ok) throw new s.AppError('INVALID_CREDENTIALS', 401);
  tries.delete(ip ?? 'unknown');
  const exp = Date.now() + 8 * 3600 * 1000;
  const tv = u.token_version ?? 1;
  const body = Buffer.from(JSON.stringify({ id: u.id, tv, exp })).toString('base64url');
  return {
    token: `${body}.${sign(body)}`,
    role: u.role,
    user: { id: u.id, username: u.username, displayName: u.display_name || u.username, role: u.role, teacherId: u.teacher_id ?? null },
    expiresAt: new Date(exp).toISOString(),
  };
}

async function auth(req) {
  const header = String(req.headers.authorization ?? '');
  if (!header.toLowerCase().startsWith('bearer ')) throw new s.AppError('UNAUTHENTICATED', 401);
  const raw = header.slice(7).trim();
  const parts = raw.split('.');
  if (parts.length !== 2) throw new s.AppError('UNAUTHENTICATED', 401);
  const [body, mac] = parts;
  if (!body || !mac || !same(mac, sign(body))) throw new s.AppError('UNAUTHENTICATED', 401);
  let t;
  try {
    t = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    throw new s.AppError('UNAUTHENTICATED', 401);
  }
  if (!t || !t.id || !t.exp || t.exp <= Date.now()) throw new s.AppError('UNAUTHENTICATED', 401);
  const u = (await pool.query(
    'SELECT id, username, display_name, role, teacher_id, token_version FROM users WHERE id=$1 AND is_active',
    [t.id]
  )).rows[0];
  if (!u) throw new s.AppError('UNAUTHENTICATED', 401);
  if ((u.token_version ?? 1) !== (t.tv ?? 1)) throw new s.AppError('UNAUTHENTICATED', 401);
  return u;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const SEC_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
};

function serveStatic(reqPath, res) {
  const clean = reqPath === '/' ? '/index.html' : reqPath;
  const resolved = path.resolve(publicDir, '.' + clean);
  if (!resolved.startsWith(publicDir + path.sep) && resolved !== path.join(publicDir, 'index.html')) {
    return false;
  }
  if (!existsSync(resolved) || !statSync(resolved).isFile()) return false;
  const ext = path.extname(resolved).toLowerCase();
  const mime = MIME[ext];
  if (!mime) return false;
  res.writeHead(200, {
    'content-type': mime,
    'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
    ...SEC_HEADERS,
  });
  res.end(readFileSync(resolved));
  return true;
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

export const server = http.createServer(async (req, res) => {
  const requestId = randomUUID();
  const send = (status, body) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...SEC_HEADERS });
    res.end(JSON.stringify(body));
  };

  try {
    const urlObj = new URL(req.url ?? '/', 'http://localhost');
    const pathname = urlObj.pathname;
    const query = urlObj.searchParams;

    // Serve static frontend files
    if (!pathname.startsWith('/api/')) {
      if (req.method === 'GET' && serveStatic(pathname, res)) return;
      throw new s.AppError('NOT_FOUND', 404);
    }

    const apiPath = pathname.replace(/^\/api\/v1\//, '').replace(/\/+$/, '');
    const method = req.method;

    // Parse JSON body (if any)
    let b = {};
    if (method !== 'GET' && method !== 'HEAD') {
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 2e5) throw new s.AppError('TOO_LARGE', 413);
      }
      if (raw.trim()) {
        try {
          b = JSON.parse(raw);
        } catch {
          throw new s.AppError('BAD_JSON', 400);
        }
        if (!b || typeof b !== 'object' || Array.isArray(b)) throw new s.AppError('BAD_JSON', 400);
      }
    }

    // Public auth login
    if (method === 'POST' && apiPath === 'auth/login') {
      return send(200, { data: await login(b, req.socket.remoteAddress), meta: { requestId } });
    }

    // Health check (minimal info)
    if (method === 'GET' && apiPath === 'health') {
      await pool.query('SELECT 1');
      return send(200, { data: { status: 'ok' } });
    }

    // Everything else requires authentication
    const u = await auth(req);

    // Auth session endpoints
    if (method === 'GET' && apiPath === 'auth/me') {
      return send(200, { data: { id: u.id, username: u.username, displayName: u.display_name || u.username, role: u.role, teacherId: u.teacher_id ?? null }, meta: { requestId } });
    }
    if (method === 'POST' && apiPath === 'auth/logout') {
      await pool.query('UPDATE users SET token_version = token_version + 1, updated_at=now() WHERE id=$1', [u.id]);
      return send(200, { data: { loggedOut: true }, meta: { requestId } });
    }
    if (method === 'POST' && apiPath === 'auth/change-password') {
      const data = await s.write(pool, req.headers['idempotency-key'] ?? randomUUID(), { apiPath, uid: u.id }, c => admin.changeOwnPassword(c, u.id, b, u.username));
      return send(200, { data, meta: { requestId } });
    }

    // Telegram routes (OWNER only)
    if (apiPath.startsWith('telegram/')) {
      const data = await tg.telegramRoute(pool, method, apiPath, query, b, u);
      return send(200, { data, meta: { requestId } });
    }

    // Dashboard & Global Search
    if (method === 'GET' && apiPath === 'dashboard/summary') {
      return send(200, { data: await reports.dashboardSummary(pool, u), meta: { requestId } });
    }
    if (method === 'GET' && apiPath === 'search') {
      return send(200, { data: await reports.globalSearch(pool, query, u), meta: { requestId } });
    }

    // Reports & CSV export (OWNER / STAFF only)
    let m;
    if (method === 'GET' && (m = apiPath.match(/^reports\/([a-z-]+)\/export$/))) {
      s.staffOrOwner(u.role);
      const rep = await reports.runReport(pool, m[1], query);
      const csv = reports.toCsv(rep);
      res.writeHead(200, {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="${m[1]}.csv"`,
        'cache-control': 'no-store',
        ...SEC_HEADERS,
      });
      return res.end(csv);
    }
    if (method === 'GET' && (m = apiPath.match(/^reports\/([a-z-]+)$/))) {
      s.staffOrOwner(u.role);
      return send(200, { data: await reports.runReport(pool, m[1], query), meta: { requestId } });
    }

    // Audit Logs & Settings (OWNER only)
    if (method === 'GET' && apiPath === 'audit-logs') {
      const { rows, meta } = await admin.listAuditLogs(pool, query, u.role);
      return send(200, { data: rows, meta: { ...meta, requestId } });
    }
    if (method === 'GET' && apiPath === 'owner-contact') {
      return send(200, { data: await admin.getOwnerContact(pool), meta: { requestId } });
    }
    if (method === 'GET' && apiPath === 'settings') {
      return send(200, { data: await admin.getSettings(pool, u.role), meta: { requestId } });
    }
    if ((method === 'PATCH' || method === 'POST') && apiPath === 'settings') {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        const data = await admin.updateSettings(c, b, u.username, u.role);
        await c.query('COMMIT');
        return send(200, { data, meta: { requestId } });
      } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    }

    // Users / Staff Management (OWNER only)
    if (method === 'GET' && apiPath === 'users') {
      s.ownerOnly(u.role);
      return send(200, { data: await admin.listUsers(pool), meta: { requestId } });
    }
    if (method === 'POST' && apiPath === 'users') {
      const data = await s.write(pool, req.headers['idempotency-key'], { apiPath, b }, c => admin.createUser(c, b, u.username, u.role));
      return send(201, { data, meta: { requestId } });
    }
    if (method === 'PATCH' && (m = apiPath.match(/^users\/(\d+)$/))) {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        const data = await admin.updateUser(c, m[1], b, u.username, u.role);
        await c.query('COMMIT');
        return send(200, { data, meta: { requestId } });
      } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    }
    if (method === 'POST' && (m = apiPath.match(/^users\/(\d+)\/(deactivate|reactivate|reset-password)$/))) {
      const data = await s.write(pool, req.headers['idempotency-key'] ?? randomUUID(), { apiPath, b }, c => {
        if (m[2] === 'deactivate') return admin.setUserActive(c, m[1], false, u.username, u.role, u.id);
        if (m[2] === 'reactivate') return admin.setUserActive(c, m[1], true, u.username, u.role, u.id);
        return admin.resetUserPassword(c, m[1], b, u.username, u.role);
      });
      return send(200, { data, meta: { requestId } });
    }

    // Teachers GET & PATCH & Actions
    if (method === 'GET' && apiPath === 'teachers') {
      const { rows, meta } = await s.listTeachers(pool, query, u);
      return send(200, { data: rows, meta: { ...meta, requestId } });
    }
    if (method === 'GET' && (m = apiPath.match(/^teachers\/(\d+)$/))) {
      return send(200, { data: await s.getTeacherDetail(pool, m[1], u), meta: { requestId } });
    }
    if (method === 'PATCH' && (m = apiPath.match(/^teachers\/(\d+)$/))) {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        const data = await s.updateTeacher(c, m[1], b, u.username, u.role);
        await c.query('COMMIT');
        return send(200, { data, meta: { requestId } });
      } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    }
    if (method === 'POST' && (m = apiPath.match(/^teachers\/(\d+)\/(deactivate|reactivate)$/))) {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        const data = await s.setTeacherActive(c, m[1], m[2] === 'reactivate', u.username, u.role);
        await c.query('COMMIT');
        return send(200, { data, meta: { requestId } });
      } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    }
    if (method === 'GET' && (m = apiPath.match(/^teachers\/(\d+)\/books$/))) {
      s.staffOrOwner(u.role);
      return send(200, { data: await s.listTeacherBooks(pool, m[1]), meta: { requestId } });
    }
    if (method === 'POST' && (m = apiPath.match(/^teachers\/(\d+)\/books$/))) {
      s.staffOrOwner(u.role);
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        const data = await s.upsertTeacherBook(c, m[1], b, u.username);
        await c.query('COMMIT');
        return send(201, { data, meta: { requestId } });
      } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    }
    if (method === 'DELETE' && (m = apiPath.match(/^teachers\/(\d+)\/books\/(\d+)$/))) {
      s.staffOrOwner(u.role);
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        const data = await s.deleteTeacherBook(c, m[1], m[2], u.username);
        await c.query('COMMIT');
        return send(200, { data, meta: { requestId } });
      } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    }
    if (method === 'GET' && (m = apiPath.match(/^teachers\/(\d+)\/account$/))) {
      return send(200, { data: await two.getTeacherAccountSummary(pool, m[1], u), meta: { requestId } });
    }

    // Books GET & PATCH & Actions
    if (method === 'GET' && apiPath === 'books') {
      const { rows, meta } = await s.listBooks(pool, query, u);
      return send(200, { data: rows, meta: { ...meta, requestId } });
    }
    if (method === 'GET' && (m = apiPath.match(/^books\/(\d+)$/))) {
      return send(200, { data: await s.getBook(pool, m[1], u), meta: { requestId } });
    }
    if (method === 'PATCH' && (m = apiPath.match(/^books\/(\d+)$/))) {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        const data = await s.updateBook(c, m[1], b, u.username, u.role);
        await c.query('COMMIT');
        return send(200, { data, meta: { requestId } });
      } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    }
    if (method === 'PATCH' && (m = apiPath.match(/^books\/(\d+)\/pricing$/))) {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        const data = await s.updateBookPricing(c, m[1], b, u.username, u.role);
        await c.query('COMMIT');
        return send(200, { data, meta: { requestId } });
      } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    }
    if (method === 'POST' && (m = apiPath.match(/^books\/(\d+)\/assign-owner$/))) {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        const data = await s.assignBookOwner(c, m[1], b, u.username, u.role);
        await c.query('COMMIT');
        return send(200, { data, meta: { requestId } });
      } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    }
    if (method === 'POST' && (m = apiPath.match(/^books\/(\d+)\/(deactivate|reactivate)$/))) {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        const data = await s.setBookActive(c, m[1], m[2] === 'reactivate', u.username, u.role);
        await c.query('COMMIT');
        return send(200, { data, meta: { requestId } });
      } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    }

    // Teacher Orders & Payments GET
    if (method === 'GET' && apiPath === 'teacher-orders') {
      const { rows, meta } = await s.listTeacherOrders(pool, query, u);
      return send(200, { data: rows, meta: { ...meta, requestId } });
    }
    if (method === 'GET' && (m = apiPath.match(/^teacher-orders\/(\d+)$/))) {
      return send(200, { data: await s.getTeacherOrderDetail(pool, m[1], u), meta: { requestId } });
    }
    if (method === 'GET' && apiPath === 'teacher-payments') {
      const { rows, meta } = await s.listTeacherPayments(pool, query, u);
      return send(200, { data: rows, meta: { ...meta, requestId } });
    }
    if (method === 'GET' && (m = apiPath.match(/^teacher-payments\/(\d+)$/))) {
      return send(200, { data: await s.getTeacherPaymentDetail(pool, m[1], u), meta: { requestId } });
    }

    // Student Orders GET & PATCH
    if (method === 'GET' && apiPath === 'student-orders') {
      const { rows, meta } = await two.listStudentOrders(pool, query, u);
      return send(200, { data: rows, meta: { ...meta, requestId } });
    }
    if (method === 'GET' && (m = apiPath.match(/^student-orders\/(\d+)$/))) {
      return send(200, { data: await two.getStudentOrderDetail(pool, m[1], u), meta: { requestId } });
    }
    if (method === 'PATCH' && (m = apiPath.match(/^student-orders\/(\d+)$/))) {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        const data = await two.updateStudentOrder(c, m[1], b, u.username, u.role);
        await c.query('COMMIT');
        return send(200, { data, meta: { requestId } });
      } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    }

    // Commissions & Recoveries & Account Transactions GET
    if (method === 'GET' && apiPath === 'teacher-commissions/aggregated') {
      const { rows } = await two.listAggregatedCommissions(pool, query, u);
      return send(200, { data: rows, meta: { requestId } });
    }
    if (method === 'GET' && apiPath === 'teacher-commissions/book-details') {
      const data = await two.getBookCommissionDetails(pool, query.get('teacherId'), query.get('bookId'), u);
      return send(200, { data, meta: { requestId } });
    }
    if (method === 'GET' && apiPath === 'teacher-commissions') {
      const { rows, meta } = await two.listCommissions(pool, query, u);
      return send(200, { data: rows, meta: { ...meta, requestId } });
    }
    if (method === 'GET' && (m = apiPath.match(/^teacher-commissions\/(\d+)$/))) {
      return send(200, { data: await two.getCommissionDetail(pool, m[1], u), meta: { requestId } });
    }
    if (method === 'GET' && apiPath === 'recoveries') {
      const cond = u.role === 'TEACHER' ? 'AND teacher_id = $1' : '';
      const params = u.role === 'TEACHER' ? [s.id(u.teacher_id)] : [];
      const rows = (await pool.query(`SELECT * FROM v_recoveries WHERE due > 0 ${cond} ORDER BY id`, params)).rows;
      return send(200, { data: rows, meta: { requestId } });
    }
    if (method === 'GET' && apiPath === 'account-transactions') {
      const conds = [`x.transaction_type <> 'TEACHER_PAYMENT'`];
      const params = [];
      if (u.role === 'TEACHER') {
        params.push(s.id(u.teacher_id));
        conds.push(`a.teacher_id = $${params.length}`);
      } else if (query.get('teacherId')) {
        params.push(s.id(query.get('teacherId')));
        conds.push(`a.teacher_id = $${params.length}`);
      }
      if (query.get('type')) { params.push(query.get('type')); conds.push(`x.transaction_type = $${params.length}`); }
      const rows = (await pool.query(
        `SELECT x.*, t.name AS teacher,
                EXISTS (SELECT 1 FROM account_transactions r WHERE r.reverses_transaction_id = x.id AND r.transaction_type IN ('DEPOSIT','WITHDRAWAL')) AS is_reversed
         FROM account_transactions x
         JOIN teacher_accounts a ON a.id = x.account_id
         JOIN teachers t ON t.id = a.teacher_id
         WHERE ${conds.join(' AND ')}
         ORDER BY x.id DESC LIMIT 200`,
        params
      )).rows;
      return send(200, { data: rows, meta: { requestId } });
    }

    // Idempotent financial & create POST routes (legacy + RESTful aliases)
    const posts = {
      teachers: s.createTeacher,
      books: s.createBook,
      'teacher-orders': s.createTeacherOrder,
      'teacher-payments': s.recordPayment,
      'student-orders': two.createStudentOrder,
      'student-orders/receive': two.receiveStudentOrder,
      'student-payments': two.payStudent,
      'student-deliveries': two.deliver,
      deposits: two.deposit,
      withdrawals: two.withdraw,
      'commission-credits': two.creditCommission,
      'teacher-commissions/bulk-credit': two.bulkCreditCommissions,
      'teacher-commissions/distribute-book': two.distributeBookCommissions,
      'recovery-settlements': tg.settleRecovery,
      'student-cancellations': three.cancelStudentOrder,
      'student-refunds': three.refundStudent,
      'teacher-order-cancellations': three.cancelTeacherOrder,
    };

    let fn = null;
    if (method === 'POST') {
      if ((m = apiPath.match(/^teachers\/(\d+)\/settle-debt$/))) {
        fn = (c, body, user, role) => s.settleTeacherDebtFromBalance(c, m[1], body, user, role);
      } else if ((m = apiPath.match(/^teacher-payments\/(\d+)\/allocations$/))) {
        fn = (c, body, user, role) => s.allocate(c, m[1], body, user, role);
      } else if ((m = apiPath.match(/^teacher-payments\/(\d+)\/allocations\/(\d+)\/reverse$/))) {
        fn = (c, body, user, role) => s.reverseAllocation(c, m[1], m[2], body, user, role);
      } else if ((m = apiPath.match(/^account-transactions\/(\d+)\/reverse$/))) {
        fn = (c, body, user, role) => two.reverseAccountTransaction(c, m[1], body, user, role);
      } else if ((m = apiPath.match(/^teacher-orders\/(\d+)\/cancel$/))) {
        fn = (c, body, user, role) => three.cancelTeacherOrder(c, { ...body, orderId: m[1] }, user, role);
      } else if ((m = apiPath.match(/^student-orders\/(\d+)\/receive$/))) {
        fn = (c, body, user, role) => two.receiveStudentOrder(c, { ...body, orderId: m[1] }, user, role);
      } else if ((m = apiPath.match(/^teacher-commissions\/(\d+)\/credit$/))) {
        fn = (c, body, user, role) => two.creditCommission(c, { ...body, commissionId: m[1] }, user, role);
      } else if (Object.hasOwn(posts, apiPath)) {
        fn = posts[apiPath];
      }
    }

    if (!fn) throw new s.AppError('NOT_FOUND', 404);
    const data = await s.write(pool, req.headers['idempotency-key'], { apiPath, b, uid: u.id }, c => fn(c, b, u.username, u.role, u.teacher_id));
    send(201, { data, meta: { requestId } });
  } catch (e) {
    const mapped = mapPgError(e);
    const status = e instanceof s.AppError ? e.status : mapped ? mapped.status : 500;
    const code = e instanceof s.AppError ? e.code : mapped ? mapped.code : 'INTERNAL_ERROR';
    if (status === 500) console.error(requestId, e.message);
    send(status, { error: { code, requestId } });
  }
});

if (process.argv[1]?.endsWith('server.js')) {
  server.on('error', err => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} is already in use. Stop the other server or set PORT in .env.`);
    } else {
      console.error('Server error:', err.message);
    }
    process.exit(1);
  });

  server.listen(PORT, () => {
    console.log(`Library Management System running on http://localhost:${PORT}`);
  });

  const shutdown = () => {
    server.close(() => {
      pool.end().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
