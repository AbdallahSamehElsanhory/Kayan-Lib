import test from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from '../src/services.js';
import * as stage2 from '../src/stage2.js';

const resolveBookPricing = (...args) => stage2.resolveStudentBookPricing(...args);
const resolveFreePrintPrice = (...args) => stage2.resolveStudentFreePrintPrice(...args);

test('external books use only the selected orientation price', () => {
  const book = {
    booklet_kind: 'EXTERNAL',
    external_portrait_price: '37.50',
    external_landscape_price: '42.00',
    selling_price: '999.00',
    teacher_commission: '200.00',
    owner_teacher_id: '8',
  };

  assert.deepEqual(resolveBookPricing(book, { orientation: 'PORTRAIT', unitPrice: '1' }), {
    orientation: 'PORTRAIT',
    unitPrice: '37.50',
    teacherId: null,
    teacherCommission: '0.00',
  });
  assert.deepEqual(resolveBookPricing(book, { orientation: 'LANDSCAPE' }), {
    orientation: 'LANDSCAPE',
    unitPrice: '42.00',
    teacherId: null,
    teacherCommission: '0.00',
  });
});

test('external books reject a missing selected price instead of using client or legacy prices', () => {
  const book = {
    booklet_kind: 'EXTERNAL',
    external_portrait_price: null,
    external_landscape_price: '42.00',
    selling_price: '999.00',
    teacher_commission: '200.00',
    owner_teacher_id: '8',
  };

  assert.throws(
    () => resolveBookPricing(book, { orientation: 'PORTRAIT', unitPrice: '1' }),
    error => error instanceof AppError && error.code === 'BOOK_PRICING_MISSING'
  );
});

test('teacher booklet pricing remains sourced from its stored selling price', () => {
  const book = {
    booklet_kind: 'TEACHER_BOOKLET',
    owner_teacher_id: '8',
    selling_price: '25.00',
    teacher_commission: '5.00',
  };

  assert.deepEqual(resolveBookPricing(book, { orientation: 'LANDSCAPE', unitPrice: '1' }), {
    orientation: null,
    unitPrice: '25.00',
    teacherId: '8',
    teacherCommission: '5.00',
  });
});

test('free printing uses only the configured setting and rejects an unset price', () => {
  assert.equal(resolveFreePrintPrice('2.25', '0'), '2.25');
  assert.throws(
    () => resolveFreePrintPrice(null, '0'),
    error => error instanceof AppError && error.code === 'FREE_PRINT_PRICING_MISSING'
  );
});
