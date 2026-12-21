import test from 'node:test'; import assert from 'node:assert/strict'; import { scryptSync } from 'node:crypto';
const { server, pool } = await import('../src/server.js');
test('cancellations, refunds and commission reversal', async () => {
  await pool.query(`INSERT INTO users(username,password_hash,role) VALUES('boss3',$1,'OWNER')`, ['s:' + scryptSync('test-password-1', 's', 32).toString('hex')]);
  await new Promise(r => server.listen(0, r));
  let token = '', n = 0;
  const call = async (path, body) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/${path}`, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), headers: { authorization: `Bearer ${token}`, 'idempotency-key': `s3-key-${++n}` } });
    return { status: r.status, ...await r.json() };
  };
  token = (await call('auth/login', { username: 'boss3', password: 'test-password-1' })).data.token;
  const teacherId = (await call('teachers', { name: 'ن' })).data.id;
  const bookId = (await call('books', { title: 'ب', bookCode: 'S3-BK', author: 'مؤلف', publisher: 'ناشر', ownerTeacherId: teacherId, libraryPrice: '58.00', sellingPrice: '65.00' })).data.id;
  const book100 = (await call('books', { title: 'ب100', bookCode: 'S3-BK100', author: 'مؤلف', publisher: 'ناشر', ownerTeacherId: teacherId, libraryPrice: '100.00', sellingPrice: '110.00' })).data.id;
  const make = async () => (await call('student-orders', { teacherId, studentName: 'ط', items: [{ bookId, quantity: 20 }] })).data.id;
  const mine = async () => (await call('teachers')).data.find(t => t.id === teacherId);
  const credit = async () => call('commission-credits', { commissionId: (await call('teacher-commissions')).data.find(c => c.teacher_id === teacherId && c.status === 'PENDING').id });

  const a = await make();
  await call('student-payments', { orderId: a, amount: '1300' });
  const itemId = (await pool.query('SELECT id FROM student_order_items WHERE student_order_id=$1', [a])).rows[0].id;
  await call('student-deliveries', { orderId: a, itemId, quantity: 5 });
  await credit();
  const x = (await call('student-cancellations', { orderId: a, reason: 'test' })).data;
  assert.deepEqual([x.total, x.refund_due, x.cancelled], ['325.00', '975.00', '15']);
  assert.equal((await mine()).cash_balance, '35.00');
  assert.equal((await call('student-refunds', { orderId: a, amount: '976' })).status, 409);
  const two = await Promise.all([1, 2].map(() => call('student-refunds', { orderId: a, amount: '975' })));
  assert.deepEqual(two.map(r => r.status).sort(), [201, 409]);

  const b = await make();
  assert.equal((await call('student-cancellations', { orderId: b, reason: 'test' })).data.refund_due, '0.00');
  assert.equal((await mine()).pending_commission, '0');

  const c = await make(); await credit();
  await call('withdrawals', { teacherId, amount: '175' });
  assert.equal((await call('student-cancellations', { orderId: c, reason: 'test' })).status, 201);
  const [r] = (await call('recoveries')).data;
  assert.deepEqual([(await mine()).cash_balance, r.due], ['0.00', '140.00']);
  const pay = () => call('recovery-settlements', { recoveryId: r.id, amount: '140', source: 'CASH' });
  assert.deepEqual((await Promise.all([pay(), pay()])).map(x => x.status).sort(), [201, 409]);

  const order = async () => (await call('teacher-orders', { teacherId, items: [{ bookId: book100, quantity: 1 }] })).data.order_id;
  const free = await order(), paid = await order();
  const p = (await call('teacher-payments', { teacherId, amount: '40' })).data.id;
  await call(`teacher-payments/${p}/allocations`, { allocations: [{ teacherOrderId: paid, amount: '40' }] });
  assert.equal((await call('teacher-order-cancellations', { orderId: paid, reason: 'x' })).error.code, 'ORDER_HAS_PAYMENTS');
  assert.equal((await call('teacher-order-cancellations', { orderId: free, reason: 'x' })).status, 201);
  assert.equal((await mine()).order_debt, '60.00');
  await assert.rejects(pool.query('DELETE FROM student_refunds'), /POSTED_RECORD_IMMUTABLE/);
  server.closeAllConnections(); server.close(); await pool.end();
});
