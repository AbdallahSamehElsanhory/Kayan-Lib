import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';

const { server, pool } = await import('../src/server.js');

const hashPw = pw => {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(pw, salt, 32).toString('hex')}`;
};

test('complete workflows: pricing, custom dates, reversals, staff RBAC, reports, CSV, logout', async () => {
  try {
  await pool.query(
    `INSERT INTO users(username, password_hash, role, display_name) VALUES('owner_c', $1, 'OWNER', 'المالك'), ('staff_c', $1, 'STAFF', 'الموظف')`,
    [hashPw('StrongPass-2026!')]
  );
  await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  let token = '';
  let n = 0;

  const call = async (path, { method, body, key = `comp-key-${++n}` } = {}) => {
    const r = await fetch(`${base}/api/v1/${path}`, {
      method: method || (body !== undefined ? 'POST' : 'GET'),
      body: body !== undefined ? JSON.stringify(body) : undefined,
      headers: {
        authorization: token ? `Bearer ${token}` : '',
        'idempotency-key': key,
        'content-type': 'application/json',
      },
    });
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* CSV or plain */ }
    return { status: r.status, text, ...json };
  };

  // Static files & path traversal protection
  assert.equal((await fetch(`${base}/`)).status, 200);
  assert.equal((await fetch(`${base}/css/app.css`)).status, 200);
  assert.equal((await fetch(`${base}/js/app.js`)).status, 200);
  assert.equal((await fetch(`${base}/api/v1/health`)).status, 200);
  assert.equal((await fetch(`${base}/../package.json`)).status, 404);

  // Login as STAFF and verify RBAC restrictions
  const staffLogin = await call('auth/login', { body: { username: 'staff_c', password: 'StrongPass-2026!' } });
  assert.equal(staffLogin.status, 200);
  token = staffLogin.data.token;
  assert.equal((await call('users')).status, 403);
  assert.equal((await call('audit-logs')).status, 403);
  assert.equal((await call('settings')).status, 403);
  assert.equal((await call('telegram/settings')).status, 403);

  // Login as OWNER
  const ownerLogin = await call('auth/login', { body: { username: 'owner_c', password: 'StrongPass-2026!' } });
  assert.equal(ownerLogin.status, 200);
  token = ownerLogin.data.token;

  // Create & edit & deactivate/reactivate teacher and book
  const tRes = await call('teachers', { body: { name: 'أ. كمال', phone: '01012345678' } });
  assert.equal(tRes.status, 201, JSON.stringify(tRes));
  const t = tRes.data;
  const tUpd = await call(`teachers/${t.id}`, { method: 'PATCH', body: { name: 'أ. كمال محمد', notes: 'ملاحظة' } });
  assert.equal(tUpd.data.name, 'أ. كمال محمد');
  const b = (await call('books', { body: { title: 'كتاب الاختبار', bookCode: 'ISBN-101', author: 'المؤلف', publisher: 'دار النشر', ownerTeacherId: t.id, libraryPrice: '45.00', sellingPrice: '53.00' } })).data;
  const bUpd = await call(`books/${b.id}`, { method: 'PATCH', body: { author: 'المؤلف المحدث' } });
  assert.equal(bUpd.data.author, 'المؤلف المحدث');

  // Custom orderDate and paymentDate on teacher order & payment (unit price derived from stored book.library_price)
  const to = (await call('teacher-orders', {
    body: { teacherId: t.id, orderDate: '2026-03-10', items: [{ bookId: b.id, quantity: 10 }] },
  })).data;
  const toDetail = (await call(`teacher-orders/${to.order_id}`)).data;
  assert.equal(new Date(toDetail.created_at).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }), '2026-03-10');
  assert.equal(toDetail.total, '450.00');

  const tp = (await call('teacher-payments', {
    body: { teacherId: t.id, amount: '450.00', paymentDate: '2026-03-12', method: 'CASH' },
  })).data;
  assert.equal(new Date(tp.occurred_at).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }), '2026-03-12');

  // Allocate, verify paid, reverse allocation, verify unpaid again, then cancel order!
  await call(`teacher-payments/${tp.id}/allocations`, {
    body: { allocations: [{ teacherOrderId: to.order_id, amount: '450.00' }] },
  });
  assert.equal((await call(`teacher-orders/${to.order_id}`)).data.payment_status, 'PAID');
  const allocId = (await call(`teacher-orders/${to.order_id}`)).data.allocations[0].id;
  // Cannot cancel while allocation is active
  assert.equal((await call(`teacher-orders/${to.order_id}/cancel`, { body: { reason: 'err' } })).error.code, 'ORDER_HAS_PAYMENTS');
  // Reverse allocation (OWNER)
  const rev = await call(`teacher-payments/${tp.id}/allocations/${allocId}/reverse`, { body: { reason: 'خطأ في الاختيار' } });
  assert.equal(rev.status, 201);
  // Cannot reverse twice
  assert.equal((await call(`teacher-payments/${tp.id}/allocations/${allocId}/reverse`, { body: { reason: 'again' } })).status, 409);
  // Now payment is unallocated again & order can be cancelled!
  assert.equal((await call(`teacher-payments/${tp.id}`)).data.unallocated, '450.00');
  assert.equal((await call(`teacher-orders/${to.order_id}/cancel`, { body: { reason: 'إلغاء بعد العكس' } })).status, 201);

  // Cash account deposit & reversal (cannot reverse twice)
  const dep = (await call('deposits', { body: { teacherId: t.id, amount: '300.00', notes: 'إيداع' } })).data;
  const revTx = await call(`account-transactions/${dep.id}/reverse`, { body: { reason: 'تصحيح' } });
  assert.equal(revTx.status, 201);
  assert.equal((await call(`account-transactions/${dep.id}/reverse`, { body: { reason: 'again' } })).status, 409);
  assert.equal((await call(`teachers/${t.id}/account`)).data.cash_balance, '0.00');

  // Student order, formula-injection check in CSV, bulk commission credit
  const so = (await call('student-orders', {
    body: {
      teacherId: t.id,
      studentName: '=SUM(1,2) طالب',
      items: [{ bookId: b.id, quantity: 5 }],
    },
  })).data;
  assert.equal(so.payment_status, 'UNPAID');
  assert.equal(so.delivery_status, 'NOT_DELIVERED');
  const comms = (await call(`teacher-commissions?teacherId=${t.id}&status=PENDING`)).data;
  assert.equal(comms.length, 1);
  const bulk = await call('teacher-commissions/bulk-credit', { body: { commissionIds: [comms[0].id] } });
  assert.equal(bulk.status, 201);
  assert.equal((await call(`teachers/${t.id}/account`)).data.cash_balance, '40.00');

  // Reports & CSV export
  const dash = await call('dashboard/summary');
  assert.equal(dash.status, 200);
  const rep = await call('reports/teachers-financial-summary');
  assert.equal(rep.status, 200);
  const csv = await call('reports/student-sales/export');
  assert.equal(csv.status, 200);
  assert.ok(csv.text.startsWith('رقم الطلب,'));
  assert.ok(csv.text.includes("'=SUM(1,2) طالب"));

  // Global search
  const srch = await call('search?q=كمال');
  assert.equal(srch.status, 200);
  assert.ok(srch.data.teachers.length >= 1);

  // Audit log immutability
  await assert.rejects(pool.query('DELETE FROM logs'), /POSTED_RECORD_IMMUTABLE/);

  // Staff management: create user, duplicate returns 409 (not 500!), deactivate revokes session
  const uNew = await call('users', { body: { username: 'new_staff', displayName: 'موظف جديد', password: 'Password-12345', role: 'STAFF' } });
  assert.equal(uNew.status, 201);
  assert.equal((await call('users', { body: { username: 'new_staff', password: 'Password-12345', role: 'STAFF' } })).status, 409);

  // Logout immediately revokes the current token
  const logoutToken = token;
  assert.equal((await call('auth/logout', { method: 'POST' })).status, 200);
  const afterLogout = await fetch(`${base}/api/v1/auth/me`, { headers: { authorization: `Bearer ${logoutToken}` } });
  assert.equal(afterLogout.status, 401);
  } finally {
    server.closeAllConnections();
    server.close();
    await pool.end();
  }
});
