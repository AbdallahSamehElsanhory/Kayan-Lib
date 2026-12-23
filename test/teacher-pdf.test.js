import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimpleReportPdf } from '../src/lib/pdf-report.js';

test('teacher report generator returns a valid PDF buffer', async () => {
  const pdf = await createSimpleReportPdf({
    title: 'Teacher orders',
    subtitle: 'Kayan Library',
    teacherName: 'Test Teacher',
    period: '2026-03-01 — 2026-03-31',
    rows: ['TO-1 | Math × 2'],
    totals: ['Orders: 1', 'Outstanding: 12.00 EGP'],
    contact: { name: 'Kayan Library' },
  });

  assert.ok(Buffer.isBuffer(pdf));
  assert.equal(pdf.subarray(0, 5).toString('ascii'), '%PDF-');
  assert.ok(pdf.toString('latin1').includes('%%EOF'));
});
