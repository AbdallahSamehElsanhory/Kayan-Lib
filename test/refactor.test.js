import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';

const { server, pool } = await import('../src/server.js');

const hashPw = pw => {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(pw, salt, 32).toString('hex')}`;
};

test('business refactor: book ownership, fixed pricing, teacher RBAC, payment methods, unified receive, telegram reports', async () => {
  try {
    await pool.query(
      `INSERT INTO users(username, password_hash, role, display_name) VALUES('owner_r', $1, 'OWNER', 'المالك')`,
      [hashPw('StrongPass-2026!')]
    );
    await new Promise(r => server.listen(0, r));
    const base = `http://127.0.0.1:${server.address().port}/api/v1/`;
    let token = '';
    let n = 0;

    const call = async (path, { method, body, key = `ref-key-${++n}` } = {}) => {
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

    token = (await call('auth/login', { body: { username: 'owner_r', password: 'StrongPass-2026!' } })).data.token;

    // 1. Cannot create book when no teachers exist
    const noTeacherBook = await call('books', {
      body: { title: 'كتاب', bookCode: 'C1', author: 'مؤلف', publisher: 'ناشر', ownerTeacherId: '1', libraryPrice: '40', sellingPrice: '50' },
    });
    assert.equal(noTeacherBook.status, 422);
    assert.equal(noTeacherBook.error.code, 'NO_TEACHERS_EXIST');

    // Create two teachers
    const t1 = (await call('teachers', { body: { name: 'أ. طارق الأول' } })).data;
    const t2 = (await call('teachers', { body: { name: 'أ. نادر الثاني' } })).data;

    // 2. Book validation tests
    assert.equal((await call('books', { body: { title: 'ك', bookCode: 'C1', publisher: 'ناشر', ownerTeacherId: t1.id, libraryPrice: '40', sellingPrice: '50' } })).error.code, 'AUTHOR_REQUIRED');
    assert.equal((await call('books', { body: { title: 'ك', bookCode: 'C1', author: 'مؤلف', ownerTeacherId: t1.id, libraryPrice: '40', sellingPrice: '50' } })).error.code, 'PUBLISHER_REQUIRED');
    assert.equal((await call('books', { body: { title: 'ك', bookCode: 'C1', author: 'مؤلف', publisher: 'ناشر', ownerTeacherId: '99999', libraryPrice: '40', sellingPrice: '50' } })).error.code, 'TEACHER_UNAVAILABLE');

    // Commission calculation: Selling = 65, Library = 50 -> Commission = 15
    const b1 = (await call('books', {
      body: { title: 'الفيزياء الحديثة', bookCode: 'PHY-01', author: 'أ. طارق', publisher: 'دار العلوم', ownerTeacherId: t1.id, libraryPrice: '50.00', sellingPrice: '65.00' },
    })).data;
    assert.equal(b1.teacher_commission, '15.00');

    // Manual commission adjustment: libraryPrice=40 + commission=12 -> sellingPrice=52 (if sellingPrice omitted or matching)
    const b1b = (await call('books', {
      body: { title: 'الكيمياء', bookCode: 'CHM-01', author: 'أ. طارق', publisher: 'دار العلوم', ownerTeacherId: t1.id, libraryPrice: '40.00', teacherCommission: '12.00' },
    })).data;
    assert.equal(b1b.selling_price, '52.00');

    // Reject duplicate book code (case-insensitive)
    assert.equal((await call('books', {
      body: { title: 'مكرر', bookCode: 'phy-01', author: 'أ', publisher: 'ب', ownerTeacherId: t1.id, libraryPrice: '10', sellingPrice: '20' },
    })).status, 409);

    // Book owned by t2
    const b2 = (await call('books', {
      body: { title: 'رياضيات متقدمة', bookCode: 'MTH-02', author: 'أ. نادر', publisher: 'المعرفة', ownerTeacherId: t2.id, libraryPrice: '30.00', sellingPrice: '45.00' },
    })).data;

    // 3. Create TEACHER user for t1 and test ownership & RBAC
    const uT1 = await call('users', {
      body: { username: 'teacher_t1', displayName: 'أ. طارق', password: 'StrongPass-2026!', role: 'TEACHER', teacherId: t1.id },
    });
    assert.equal(uT1.status, 201);

    const ownerToken = token;
    token = (await call('auth/login', { body: { username: 'teacher_t1', password: 'StrongPass-2026!' } })).data.token;

    // Teacher sees only own books
    const t1Books = (await call('books')).data;
    assert.ok(t1Books.every(b => String(b.owner_teacher_id) === String(t1.id)));
    assert.ok(!t1Books.some(b => String(b.id) === String(b2.id)));
    // Teacher cannot view t2's book or t2's profile
    assert.equal((await call(`books/${b2.id}`)).status, 403);
    assert.equal((await call(`teachers/${t2.id}`)).status, 403);
    // Teacher cannot order t2's book or order on behalf of t2
    assert.equal((await call('teacher-orders', { body: { teacherId: t1.id, items: [{ bookId: b2.id, quantity: 2 }] } })).error.code, 'BOOK_NOT_OWNED_BY_TEACHER');
    assert.equal((await call('teacher-orders', { body: { teacherId: t2.id, items: [{ bookId: b2.id, quantity: 2 }] } })).status, 403);

    // Teacher CAN order own book, and server ignores tampered unitPrice
    const t1Order = (await call('teacher-orders', {
      body: { teacherId: t1.id, items: [{ bookId: b1.id, quantity: 4, unitPrice: '1.00' }] },
    })).data;
    assert.equal(t1Order.total, '200.00'); // 4 * 50.00, NOT 4 * 1.00

    // Switch back to OWNER
    token = ownerToken;

    // 4. Payment methods validation (all 5 accepted, invalid rejected)
    for (const pm of ['CASH', 'VODAFONE_CASH', 'INSTA_PAY', 'FAWRY', 'OTHER']) {
      const p = await call('teacher-payments', { body: { teacherId: t1.id, amount: '10.00', method: pm } });
      assert.equal(p.status, 201, `Expected ${pm} to succeed`);
      assert.equal(p.data.payment_method, pm);
    }
    const badPm = await call('teacher-payments', { body: { teacherId: t1.id, amount: '10.00', method: 'BITCOIN' } });
    assert.equal(badPm.status, 422);
    assert.equal(badPm.error.code, 'INVALID_PAYMENT_METHOD');

    // 5. Student order uses stored selling price & commission (tampered client values ignored)
    const so = (await call('student-orders', {
      body: {
        teacherId: t1.id,
        studentName: 'سعيد علي',
        items: [{ bookId: b1.id, quantity: 10, unitSalePrice: '1.00', teacherCommissionPerCopy: '999.00' }],
      },
    })).data;
    assert.equal(so.total, '650.00'); // 10 * 65.00
    assert.equal(so.payment_status, 'UNPAID');
    assert.equal(so.delivery_status, 'NOT_DELIVERED');

    // Before receive: commission is PENDING, confirmed_commission is 0
    let t1Summary = (await call(`teachers/${t1.id}`)).data;
    assert.equal(t1Summary.pending_commission, '150.00');
    assert.equal(t1Summary.confirmed_commission, '0');

    // Teacher cannot call receive
    token = (await call('auth/login', { body: { username: 'teacher_t1', password: 'StrongPass-2026!' } })).data.token;
    assert.equal((await call(`student-orders/${so.id}/receive`, { body: { paymentMethod: 'CASH' } })).status, 403);
    token = ownerToken;

    // 6. Unified "تم الاستلام" (Receive + Pay + Confirm Commission atomically)
    const recvKey = 'receive-once-key-1';
    const recv = await call(`student-orders/${so.id}/receive`, {
      body: { paymentMethod: 'VODAFONE_CASH', reference: 'VF-991' },
      key: recvKey,
    });
    assert.equal(recv.status, 201);
    assert.equal(recv.data.payment_status, 'PAID');
    assert.equal(recv.data.delivery_status, 'DELIVERED');
    assert.equal(recv.data.paid, '650.00');
    assert.equal(recv.data.delivered, '10');

    // Idempotent retry returns same result, different key rejects with ORDER_ALREADY_RECEIVED
    assert.equal((await call(`student-orders/${so.id}/receive`, { body: { paymentMethod: 'VODAFONE_CASH', reference: 'VF-991' }, key: recvKey })).status, 201);
    assert.equal((await call(`student-orders/${so.id}/receive`, { body: { paymentMethod: 'CASH' } })).error.code, 'ORDER_ALREADY_RECEIVED');

    // Commission is now CONFIRMED (undistributed balance), NOT cash_balance
    t1Summary = (await call(`teachers/${t1.id}`)).data;
    assert.equal(t1Summary.pending_commission, '0');
    assert.equal(t1Summary.confirmed_commission, '150.00');
    assert.equal(t1Summary.cash_balance, '0.00');

    // Credit confirmed commission to cash account
    const commRow = (await call(`teacher-commissions?teacherId=${t1.id}&status=CONFIRMED`)).data[0];
    assert.ok(commRow);
    const cred = await call(`teacher-commissions/${commRow.id}/credit`, { body: {} });
    assert.equal(cred.status, 201);
    t1Summary = (await call(`teachers/${t1.id}`)).data;
    assert.equal(t1Summary.confirmed_commission, '0');
    assert.equal(t1Summary.credited_commission, '150.00');
    assert.equal(t1Summary.cash_balance, '150.00');

    // Future book pricing update does not alter historical order
    const updPrice = await call(`books/${b1.id}/pricing`, { method: 'PATCH', body: { libraryPrice: '80.00', sellingPrice: '100.00' } });
    assert.equal(updPrice.status, 200);
    assert.equal((await call(`teacher-orders/${t1Order.order_id}`)).data.total, '200.00');

    // 7. Telegram Two Reports + Strict Separation (No internal leaks, no other teacher data)
    const invRep = (await call(`telegram/preview?teacherId=${t1.id}&reportType=INVENTORY`)).data;
    const finRep = (await call(`telegram/preview?teacherId=${t1.id}&reportType=FINANCIAL`)).data;

    assert.match(invRep.message, /تقرير جردي كامل للمدرس/);
    assert.match(invRep.message, /PHY-01/);
    assert.ok(!invRep.message.includes('MTH-02'), 'Must not include other teacher books');
    assert.ok(!invRep.message.includes('نادر'), 'Must not include other teacher name');

    assert.match(finRep.message, /تقرير الحساب المالي للمدرس/);
    assert.match(finRep.message, /150\.00/);
    assert.match(finRep.message, /200\.00/);

    for (const msg of [invRep.message, finRep.message]) {
      for (const forbidden of ['teacher_commissions', 'account_transactions', 'student_order_items', 'SELECT ', '/api/v1', 'SESSION_SECRET', 'SETTINGS_ENCRYPTION_KEY', 'Stack', 'Error:']) {
        assert.ok(!msg.includes(forbidden), `Report leaked forbidden string: ${forbidden}`);
      }
    }
  } finally {
    server.closeAllConnections();
    server.close();
    await pool.end();
  }
});
