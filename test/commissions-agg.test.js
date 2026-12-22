import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';

const { server, pool } = await import('../src/server.js');

const hashPw = pw => {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(pw, salt, 32).toString('hex')}`;
};

test('book-level commission aggregation, details reconciliation, full distribution, concurrency & RBAC', async () => {
  try {
    await pool.query(
      `INSERT INTO users(username, password_hash, role, display_name) VALUES('owner_agg', $1, 'OWNER', 'المالك'), ('staff_agg', $1, 'STAFF', 'موظف')`,
      [hashPw('StrongPass-2026!')]
    );
    await new Promise(r => server.listen(0, r));
    const base = `http://127.0.0.1:${server.address().port}/api/v1/`;
    let token = '';
    let n = 0;

    const call = async (path, { method, body, key = `agg-key-${++n}` } = {}) => {
      const r = await fetch(base + path, {
        method: method || (body !== undefined ? 'POST' : 'GET'),
        body: body !== undefined ? JSON.stringify(body) : undefined,
        headers: {
          authorization: token ? `Bearer ${token}` : '',
          'idempotency-key': key,
          'content-type': 'application/json',
        },
      });
      const json = await r.json().catch(() => ({}));
      return { status: r.status, ...json };
    };

    const ownerToken = (await call('auth/login', { body: { username: 'owner_agg', password: 'StrongPass-2026!' } })).data.token;
    const staffToken = (await call('auth/login', { body: { username: 'staff_agg', password: 'StrongPass-2026!' } })).data.token;
    token = ownerToken;

    // Create two teachers, both having a book with identical title "مراجعة نهائية", plus t1 has a second book
    const t1 = (await call('teachers', { body: { name: 'أ. خالد' } })).data;
    const t2 = (await call('teachers', { body: { name: 'أ. مروان' } })).data;

    await call('users', {
      body: { username: 'teacher_khalid', displayName: 'أ. خالد', password: 'StrongPass-2026!', role: 'TEACHER', teacherId: t1.id },
    });
    const t1Token = (await call('auth/login', { body: { username: 'teacher_khalid', password: 'StrongPass-2026!' } })).data.token;

    const b1 = (await call('books', {
      body: { title: 'مراجعة نهائية', ownerTeacherId: t1.id, libraryPrice: '40.00', sellingPrice: '50.00' }, // comm = 10
    })).data;
    const b1_second = (await call('books', {
      body: { title: 'بنك أسئلة', ownerTeacherId: t1.id, libraryPrice: '30.00', sellingPrice: '45.00' }, // comm = 15
    })).data;
    const b2 = (await call('books', {
      body: { title: 'مراجعة نهائية', ownerTeacherId: t2.id, libraryPrice: '50.00', sellingPrice: '70.00' }, // comm = 20
    })).data;

    // Create 2 received student orders for (t1, b1), 1 unreceived (PENDING) order for (t1, b1), 1 received for (t1, b1_second), 1 received for (t2, b2)
    const so1 = (await call('student-orders', { body: { teacherId: t1.id, studentName: 'طالب 1', items: [{ bookId: b1.id, quantity: 3 }] } })).data; // 3 * 10 = 30
    const so2 = (await call('student-orders', { body: { teacherId: t1.id, studentName: 'طالب 2', items: [{ bookId: b1.id, quantity: 5 }] } })).data; // 5 * 10 = 50
    await call('student-orders', { body: { teacherId: t1.id, studentName: 'طالب معلق', items: [{ bookId: b1.id, quantity: 10 }] } }); // PENDING (excluded)
    const so3 = (await call('student-orders', { body: { teacherId: t1.id, studentName: 'طالب 3', items: [{ bookId: b1_second.id, quantity: 2 }] } })).data; // 2 * 15 = 30
    const so4 = (await call('student-orders', { body: { teacherId: t2.id, studentName: 'طالب 4', items: [{ bookId: b2.id, quantity: 4 }] } })).data; // 4 * 20 = 80

    await call(`student-orders/${so1.id}/receive`, { body: { paymentMethod: 'CASH' } });
    await call(`student-orders/${so2.id}/receive`, { body: { paymentMethod: 'VODAFONE_CASH' } });
    await call(`student-orders/${so3.id}/receive`, { body: { paymentMethod: 'INSTA_PAY' } });
    await call(`student-orders/${so4.id}/receive`, { body: { paymentMethod: 'FAWRY' } });

    // 1. Verify aggregated rows: 3 distinct rows (t1+b1 = 80, t1+b1_second = 30, t2+b2 = 80)
    const agg = (await call('teacher-commissions/aggregated')).data;
    assert.equal(agg.length, 3);

    const rowT1B1 = agg.find(r => String(r.teacher_id) === String(t1.id) && String(r.book_id) === String(b1.id));
    const rowT1B2 = agg.find(r => String(r.teacher_id) === String(t1.id) && String(r.book_id) === String(b1_second.id));
    const rowT2B2 = agg.find(r => String(r.teacher_id) === String(t2.id) && String(r.book_id) === String(b2.id));

    assert.equal(rowT1B1.total_outstanding, '80.00');
    assert.equal(rowT1B1.orders_count, 2);
    assert.equal(rowT1B2.total_outstanding, '30.00');
    assert.equal(rowT2B2.total_outstanding, '80.00');

    // 2. Verify details reconcile exactly with aggregated row
    const det = (await call(`teacher-commissions/book-details?teacherId=${t1.id}&bookId=${b1.id}`)).data;
    assert.equal(det.totalEligible, '80.00');
    assert.equal(det.orders.length, 2);
    assert.equal(det.orders[0].remaining_eligible, '30.00');
    assert.equal(det.orders[1].remaining_eligible, '50.00');

    // 3. RBAC checks: STAFF and TEACHER cannot distribute; TEACHER cannot view t2's book details
    token = staffToken;
    assert.equal((await call('teacher-commissions/distribute-book', { body: { teacherId: t1.id, bookId: b1.id } })).status, 403);
    token = t1Token;
    assert.equal((await call('teacher-commissions/distribute-book', { body: { teacherId: t1.id, bookId: b1.id } })).status, 403);
    assert.equal((await call(`teacher-commissions/book-details?teacherId=${t2.id}&bookId=${b2.id}`)).status, 403);
    const t1Agg = (await call('teacher-commissions/aggregated')).data;
    assert.ok(t1Agg.every(r => String(r.teacher_id) === String(t1.id)));
    token = ownerToken;

    // 4. Concurrent distribution attempts: only ONE succeeds (201), the other gets 409 NO_ELIGIBLE_COMMISSIONS
    const [d1, d2] = await Promise.all([
      call('teacher-commissions/distribute-book', { body: { teacherId: t1.id, bookId: b1.id }, key: 'dist-race-1' }),
      call('teacher-commissions/distribute-book', { body: { teacherId: t1.id, bookId: b1.id }, key: 'dist-race-2' }),
    ]);
    assert.deepEqual([d1.status, d2.status].sort(), [201, 409]);
    const winner = d1.status === 201 ? d1 : d2;
    assert.equal(winner.data.distributedAmount, '80.00');
    assert.equal(winner.data.cashBalance, '80.00');
    assert.equal(winner.data.confirmedCommission, '30.00'); // only b1_second remains confirmed
    assert.equal(winner.data.creditedCommission, '80.00');

    // 5. Idempotent retry returns same 201 without double-crediting
    const retry = await call('teacher-commissions/distribute-book', {
      body: { teacherId: t1.id, bookId: b1.id },
      key: d1.status === 201 ? 'dist-race-1' : 'dist-race-2',
    });
    assert.equal(retry.status, 201);
    assert.equal((await call(`teachers/${t1.id}`)).data.cash_balance, '80.00');

    // 6. Distributed book disappears from aggregated outstanding list; other books remain
    const aggAfter = (await call('teacher-commissions/aggregated')).data;
    assert.equal(aggAfter.length, 2);
    assert.ok(!aggAfter.some(r => String(r.teacher_id) === String(t1.id) && String(r.book_id) === String(b1.id)));
  } finally {
    server.closeAllConnections();
    server.close();
    await pool.end();
  }
});
