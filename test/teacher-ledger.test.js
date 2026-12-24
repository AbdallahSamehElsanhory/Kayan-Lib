import test from 'node:test';
import assert from 'node:assert/strict';
import * as stage2 from '../src/stage2.js';
import * as services from '../src/services.js';

const summarize = (...args) => stage2.summarizeTeacherCommissions(...args);
const mergeLedger = (...args) => stage2.mergeTeacherLedgerRows(...args);

test('teacher commission summary separates earned, transferred, pending, and per-book totals', () => {
  const booklets = [
    { book_id: '10', book_title: 'Math' },
    { book_id: '11', book_title: 'Science' },
  ];
  const commissions = [
    { book_id: '10', quantity: 3, net: '15.00', status: 'PENDING' },
    { book_id: '10', quantity: 2, net: '10.00', status: 'CREDITED' },
    { book_id: '10', quantity: 1, net: '4.00', status: 'CONFIRMED' },
  ];

  assert.deepEqual(summarize(booklets, commissions), [
    { bookId: '10', bookTitle: 'Math', quantity: 6, earned: '29.00', transferred: '10.00', pending: '19.00' },
    { bookId: '11', bookTitle: 'Science', quantity: 0, earned: '0.00', transferred: '0.00', pending: '0.00' },
  ]);
});

test('teacher commission totals use net amounts after reversals, including credited commissions', () => {
  const rows = summarize([], [
    { book_id: '10', book_title: 'Math', quantity: 2, total_amount: '10.00', net: '7.00', status: 'CREDITED' },
    { book_id: '10', book_title: 'Math', quantity: 1, total_amount: '5.00', net: '0.00', status: 'REVERSED' },
  ]);

  assert.deepEqual(rows, [
    { bookId: '10', bookTitle: 'Math', quantity: 3, earned: '7.00', transferred: '7.00', pending: '0.00' },
  ]);
});

test('teacher account ledger merges order debt events without turning them into cash transactions', () => {
  const rows = mergeLedger(
    [{ id: '3', transaction_type: 'DEPOSIT', amount: '20.00', balance_effect: '20.00', occurred_at: '2026-03-02T10:00:00Z' }],
    [{ order_id: '5', order_number: 'TO-5', total: '12.00', paid: '2.00', outstanding: '10.00', created_at: '2026-03-01T10:00:00Z' }]
  );

  assert.deepEqual(rows.map(row => [row.eventId, row.eventType, row.amount, row.cashEffect, row.debtEffect]), [
    ['order-5', 'TEACHER_ORDER', '12.00', '0.00', '12.00'],
    ['transaction-3', 'DEPOSIT', '20.00', '20.00', '0.00'],
  ]);
});

test('teacher account ledger includes allocated payments and reversals without duplicating cash balance', () => {
  const rows = mergeLedger(
    [{ id: '9', transaction_type: 'TEACHER_PAYMENT', amount: '5.00', balance_effect: '0.00', occurred_at: '2026-03-02T10:00:00Z' }],
    [{ order_id: '5', order_number: 'TO-5', status: 'CANCELLED', total: '12.00', paid: '3.00', created_at: '2026-03-01T10:00:00Z', updated_at: '2026-03-03T10:00:00Z' }],
    [{ id: '4', amount: '2.00', reason: 'Correct allocation', order_number: 'TO-5', order_status: 'CANCELLED', created_at: '2026-03-04T10:00:00Z' }],
    [{ id: '6', amount: '3.00', allocated_at: '2026-03-02T11:00:00Z', order_number: 'TO-5', order_status: 'CANCELLED' }]
  );

  assert.deepEqual(rows.map(row => [row.eventType, row.amount, row.cashEffect, row.debtEffect]), [
    ['TEACHER_ORDER', '12.00', '0.00', '12.00'],
    ['TEACHER_PAYMENT', '5.00', '0.00', '0.00'],
    ['TEACHER_PAYMENT_ALLOCATION', '3.00', '0.00', '-3.00'],
    ['TEACHER_ORDER_CANCELLED', '9.00', '0.00', '-9.00'],
    ['TEACHER_PAYMENT_REVERSAL', '2.00', '0.00', '2.00'],
  ]);
});

test('teacher account ledger accepts negative balance effects for settlements and withdrawals', () => {
  const rows = mergeLedger([
    { id: '12', transaction_type: 'DEBT_SETTLEMENT', amount: '20.00', balance_effect: '-20.00', occurred_at: '2026-03-02T10:00:00Z' },
  ], []);

  assert.equal(rows[0].cashEffect, '-20.00');
  assert.equal(rows[0].debtEffect, '-20.00');
});

test('teacher order paid amount accepts explicit zero', () => {
  assert.equal(services.paidAmountOrZero('0'), '0.00');
  assert.equal(services.paidAmountOrZero(''), '0.00');
  assert.equal(services.paidAmountOrZero('25.50'), '25.50');
});
