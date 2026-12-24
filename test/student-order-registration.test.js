import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const stage2 = await readFile(new URL('../src/stage2.js', import.meta.url), 'utf8');
const page = await readFile(new URL('../src/app/student-orders/page.tsx', import.meta.url), 'utf8');
const migration = await readFile(new URL('../db/Phase one.sql', import.meta.url), 'utf8');
const backend = await readFile(new URL('../src/lib/next-backend.js', import.meta.url), 'utf8');
const pdf = await readFile(new URL('../src/lib/pdf-report.js', import.meta.url), 'utf8');

test('student order creation supports initial paid amount and delivery date', () => {
  assert.match(stage2, /paid_amount/);
  assert.match(stage2, /delivery_date/);
  assert.match(stage2, /invoice_number/);
  assert.match(stage2, /OVERPAYMENT/);
  assert.match(stage2, /paidAmountOrZero/);
});

test('student order UI uses one phone plus paid and delivery fields', () => {
  assert.match(page, /sPaidAmount/);
  assert.match(page, /sDeliveryDate/);
  assert.match(page, /studentPhone: sPhone/);
  assert.doesNotMatch(page, /sGuardianPhone|guardianPhone/);
  assert.match(page, /student-orders\/\$\{detail\.id\}\/pdf/);
});

test('migration preserves invoice and delivery compatibility', () => {
  assert.match(migration, /paid_amount numeric\(12,2\) DEFAULT 0 NOT NULL/);
  assert.match(migration, /delivery_date date/);
  assert.match(migration, /invoice_number text/);
  assert.match(migration, /student_order_invoice_unique/);
  assert.match(migration, /CREATE VIEW public.v_student_orders AS/);
});

test('student invoice PDF route and renderer are registered', () => {
  assert.match(backend, /student-orders\\\/\(\\d\+\)\\\/pdf/);
  assert.match(pdf, /createStudentOrderPdf/);
});
