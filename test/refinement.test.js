import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
const entries = JSON.parse(readFileSync(new URL('../src/lib/translations.json', import.meta.url), 'utf8'));
const DICT = {
  ar: Object.fromEntries(entries.map(e => [e.key, e.ar])),
  en: Object.fromEntries(entries.map(e => [e.key, e.en])),
};

const { server, pool } = await import('../src/server.js');

const hashPw = pw => {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(pw, salt, 32).toString('hex')}`;
};

test('refinement: removed book metadata, edit pricing, teacher debt settlement from balance, i18n parity', async () => {
  try {
    // 1. i18n parity check (ar & en have exact same keys and non-empty values)
    const arKeys = Object.keys(DICT.ar).sort();
    const enKeys = Object.keys(DICT.en).sort();
    assert.deepEqual(enKeys, arKeys, 'English and Arabic translation dictionaries must have identical keys');
    for (const k of arKeys) {
      assert.ok(String(DICT.ar[k]).trim().length > 0, `Empty Arabic translation for ${k}`);
      assert.ok(String(DICT.en[k]).trim().length > 0, `Empty English translation for ${k}`);
    }

    // 2. Verify removed book columns no longer exist in DB
    const cols = (await pool.query(
      `SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='books'`
    )).rows.map(r => r.column_name);
    for (const removed of ['book_code', 'author', 'publisher', 'edition', 'isbn']) {
      assert.ok(!cols.includes(removed), `Column books.${removed} should have been removed`);
    }

    await pool.query(
      `INSERT INTO users(username, password_hash, role, display_name) VALUES('owner_ref', $1, 'OWNER', 'المالك'), ('staff_ref', $1, 'STAFF', 'موظف')`,
      [hashPw('StrongPass-2026!')]
    );
    await new Promise(r => server.listen(0, r));
    const base = `http://127.0.0.1:${server.address().port}/api/v1/`;
    let token = '';
    let n = 0;

    const call = async (path, { method, body, key = `rf-key-${++n}` } = {}) => {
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

    token = (await call('auth/login', { body: { username: 'owner_ref', password: 'StrongPass-2026!' } })).data.token;

    const teacher = (await call('teachers', { body: { name: 'أ. حسام' } })).data;
    const book = (await call('books', {
      body: { title: 'كتاب المراجعة', ownerTeacherId: teacher.id, libraryPrice: '50.00', sellingPrice: '65.00' },
    })).data;
    assert.equal(book.teacher_commission, '15.00');

    // Create historical teacher order (10 * 50 = 500) and student order (2 * 65 = 130, comm = 30)
    const o1 = (await call('teacher-orders', { body: { teacherId: teacher.id, items: [{ bookId: book.id, quantity: 10 }] } })).data;
    assert.equal(o1.total, '500.00');
    const so1 = (await call('student-orders', { body: { teacherId: teacher.id, studentName: 'طالب 1', items: [{ bookId: book.id, quantity: 2 }] } })).data;
    assert.equal(so1.total, '130.00');

    // Edit book using same pricing interface (manual commission=25 -> sellingPrice=75, libraryPrice=50)
    const edited = await call(`books/${book.id}`, {
      method: 'PATCH',
      body: { title: 'كتاب المراجعة (معدل)', libraryPrice: '50.00', teacherCommission: '25.00' },
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.data.selling_price, '75.00');
    assert.equal(edited.data.teacher_commission, '25.00');

    // Historical orders remain unchanged; new student order uses updated price (75.00)
    assert.equal((await call(`student-orders/${so1.id}`)).data.total, '130.00');
    const so2 = (await call('student-orders', { body: { teacherId: teacher.id, studentName: 'طالب 2', items: [{ bookId: book.id, quantity: 2 }] } })).data;
    assert.equal(so2.total, '150.00');

    // Deposit 300 into teacher cash account -> cash_balance=300, order_debt=500
    await call('deposits', { body: { teacherId: teacher.id, amount: '300.00', method: 'CASH' } });
    let tSummary = (await call(`teachers/${teacher.id}`)).data;
    assert.equal(tSummary.cash_balance, '300.00');
    assert.equal(tSummary.order_debt, '500.00');

    // Cannot settle more than available balance (301 > 300)
    const overBal = await call(`teachers/${teacher.id}/settle-debt`, { body: { amount: '301.00' } });
    assert.equal(overBal.status, 409);
    assert.equal(overBal.error.code, 'INSUFFICIENT_ACCOUNT_BALANCE');

    // Settle 200 from available balance (idempotency verified)
    const settleKey = 'settle-debt-key-1';
    const settle = await call(`teachers/${teacher.id}/settle-debt`, { body: { amount: '200.00', notes: 'تسوية جزئية' }, key: settleKey });
    assert.equal(settle.status, 201);
    assert.equal(settle.data.cashBalance, '100.00');
    assert.equal(settle.data.orderDebt, '300.00');

    // Retry with same idempotency key does NOT double-deduct
    const retry = await call(`teachers/${teacher.id}/settle-debt`, { body: { amount: '200.00', notes: 'تسوية جزئية' }, key: settleKey });
    assert.equal(retry.status, 201);
    tSummary = (await call(`teachers/${teacher.id}`)).data;
    assert.equal(tSummary.cash_balance, '100.00');
    assert.equal(tSummary.order_debt, '300.00');

    // Verify DEBT_SETTLEMENT ledger transaction and allocation record exist
    const orderDetail = (await call(`teacher-orders/${o1.order_id}`)).data;
    assert.equal(orderDetail.paid, '200.00');
    assert.equal(orderDetail.outstanding, '300.00');
    assert.equal(orderDetail.allocations.length, 1);

    const txs = (await call(`account-transactions?teacherId=${teacher.id}&type=DEBT_SETTLEMENT`)).data;
    assert.equal(txs.length, 1);
    assert.equal(txs[0].amount, '200.00');
    assert.equal(txs[0].balance_effect, '-200.00');

    // Deposit 500 more (cash_balance=600, order_debt=300) -> cannot settle 301 (> debt)
    await call('deposits', { body: { teacherId: teacher.id, amount: '500.00', method: 'CASH' } });
    const overDebt = await call(`teachers/${teacher.id}/settle-debt`, { body: { amount: '301.00' } });
    assert.equal(overDebt.status, 409);
    assert.equal(overDebt.error.code, 'ALLOCATION_EXCEEDS_ORDER_OUTSTANDING');

    // ARC Agency logo served cleanly
    const rootBase = base.replace('/api/v1/', '');
    const logoRes = await fetch(`${rootBase}/images/arc-agency-logo.png`);
    assert.equal(logoRes.status, 200);
    const logoBuf = await logoRes.arrayBuffer();
    assert.equal(logoBuf.byteLength, 77306);

    // Owner contact settings: validation, persistence, and RBAC
    const badPhone = await call('settings', { method: 'PATCH', body: { owner_contact_phone: 'not-a-phone!' } });
    assert.equal(badPhone.status, 422);
    assert.equal(badPhone.error.code, 'INVALID_PHONE');

    const badEmail = await call('settings', { method: 'PATCH', body: { owner_contact_email: 'bad-email' } });
    assert.equal(badEmail.status, 422);
    assert.equal(badEmail.error.code, 'INVALID_EMAIL');

    const savedContact = await call('settings', {
      method: 'PATCH',
      body: {
        owner_contact_name: 'أ. مدير المكتبة',
        owner_contact_phone: '01011223344',
        owner_contact_whatsapp: '',
        owner_contact_email: 'owner@kayan.test',
      },
    });
    assert.equal(savedContact.status, 200);
    assert.equal(savedContact.data.owner_contact_name, 'أ. مدير المكتبة');
    assert.equal(savedContact.data.owner_contact_whatsapp, '');

    const pubContact = await call('owner-contact');
    assert.equal(pubContact.status, 200);
    assert.equal(pubContact.data.name, 'أ. مدير المكتبة');
    assert.equal(pubContact.data.phone, '01011223344');
    assert.equal(pubContact.data.email, 'owner@kayan.test');

    // STAFF can view owner-contact (200) but cannot read or edit settings (403)
    const staffToken = (await call('auth/login', { body: { username: 'staff_ref', password: 'StrongPass-2026!' } })).data.token;
    token = staffToken;
    assert.equal((await call('owner-contact')).status, 200);
    assert.equal((await call('settings')).status, 403);
    assert.equal((await call('settings', { method: 'PATCH', body: { owner_contact_name: 'Hacked' } })).status, 403);

    // Unauthenticated cannot access owner-contact or settings
    token = '';
    assert.equal((await call('owner-contact')).status, 401);
    assert.equal((await call('settings', { method: 'PATCH', body: { owner_contact_name: 'Hacked' } })).status, 401);
  } finally {
    server.closeAllConnections();
    server.close();
    await pool.end();
  }
});
