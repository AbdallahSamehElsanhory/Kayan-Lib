import test from 'node:test'; import assert from 'node:assert/strict'; import { scryptSync } from 'node:crypto';
const { server, pool } = await import('../src/server.js');
test('student orders, commissions, cash account', async () => {
  for (const [name, role] of [['boss', 'OWNER'], ['clerk', 'STAFF']])
    await pool.query('INSERT INTO users(username,password_hash,role) VALUES($1,$2,$3)', [name, 's:' + scryptSync('test-password-1', 's', 32).toString('hex'), role]);
  await new Promise(r => server.listen(0, r));
  const root = `http://127.0.0.1:${server.address().port}/`; let token = '', n = 0;
  const call = async (path, body) => {
    const r = await fetch(root + 'api/v1/' + path, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), headers: { authorization: `Bearer ${token}`, 'idempotency-key': `s2-key-${++n}` } });
    return { status: r.status, ...await r.json() };
  };
  const as = async u => token = (await call('auth/login', { username: u, password: 'test-password-1' })).data.token;
  const race = async (path, body) => (await Promise.all([call(path, body), call(path, body)])).map(r => r.status).sort();
  assert.equal((await fetch(root)).status, 200);
  await as('clerk');
  const teacherId = (await call('teachers', { name: 'م' })).data.id;
  const bookId = (await call('books', { title: 'ك', bookCode: 'S2-BK', author: 'مؤلف', publisher: 'ناشر', ownerTeacherId: teacherId, libraryPrice: '58.00', sellingPrice: '65.00' })).data.id;
  const o = (await call('student-orders', { teacherId, studentName: 'ط', date: '2026-01-15', items: [{ bookId, quantity: 20 }] })).data;
  assert.deepEqual([o.total, o.paid, o.delivered], ['1300.00', '0', '0']);
  const commissionId = (await call('teacher-commissions')).data.find(c => c.teacher_id === teacherId).id;
  assert.equal((await call('commission-credits', { commissionId })).status, 403);
  assert.deepEqual(await race('student-payments', { orderId: o.id, amount: '1000' }), [201, 409]);
  assert.deepEqual(await race('student-deliveries', { orderId: o.id }), [201, 422]);
  await as('boss');
  assert.deepEqual(await race('commission-credits', { commissionId }), [201, 409]);
  assert.deepEqual(await race('withdrawals', { teacherId, amount: '100' }), [201, 409]);
  assert.equal((await call('deposits', { teacherId, amount: '-5' })).status, 422);
  assert.equal((await call('deposits', { teacherId, amount: '5', date: '2026-02-30' })).status, 422);
  const t = (await call('teachers')).data.find(x => x.id === teacherId);
  assert.deepEqual([t.cash_balance, t.pending_commission, t.order_debt], ['40.00', '0', '0']);
  server.closeAllConnections(); server.close(); await pool.end();
});
