import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const teacherPage = await readFile(new URL('../src/app/teachers/page.tsx', import.meta.url), 'utf8');

test('teacher detail orders provide a per-order details action and show the fetched line items', () => {
  const ordersTab = teacherPage.split("{tab === 'orders' ? (")[1]?.split("{tab === 'account' ? (")[0] || '';

  assert.match(ordersTab, /openTeacherOrderDetails\(o\.order_id\)/);
  assert.match(ordersTab, /t\('details'\)/);
  assert.match(teacherPage, /selectedOrder\.items/);
  assert.match(teacherPage, /teacher-orders\/\$\{orderId\}/);
});
