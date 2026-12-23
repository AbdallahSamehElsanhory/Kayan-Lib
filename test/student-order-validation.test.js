import test from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from '../src/services.js';
import { resolveStudentOrderItem } from '../src/stage2.js';

const booklet = {
  id: '101', booklet_kind: 'TEACHER_BOOKLET', owner_teacher_id: '12', is_active: true,
  educational_stage: 'SECONDARY', grade_year: 'THIRD', selling_price: '40.00', teacher_commission: '8.00',
};
const external = {
  id: '201', booklet_kind: 'EXTERNAL', owner_teacher_id: null, is_active: true,
  educational_stage: 'SECONDARY', grade_year: 'THIRD', subject_name: 'Physics',
  external_portrait_price: '25.00', external_landscape_price: '30.00',
};

const assertCode = (action, code) => assert.throws(action, error => error instanceof AppError && error.code === code);

test('external order items resolve only a matching ownerless external book and registered orientation price', () => {
  assert.deepEqual(resolveStudentOrderItem(external, {
    itemType: 'EXTERNAL_BOOK', educationalStage: 'SECONDARY', gradeYear: 'THIRD',
    subjectName: 'Physics', orientation: 'LANDSCAPE', quantity: 2,
  }), {
    itemType: 'EXTERNAL_BOOK', orientation: 'LANDSCAPE', unitPrice: '30.00',
    teacherId: null, teacherCommission: '0.00', educationalStage: 'SECONDARY',
    gradeYear: 'THIRD', subjectName: 'Physics',
  });
});

test('booklet order items require the selected teacher and exact grade context', () => {
  assert.deepEqual(resolveStudentOrderItem(booklet, {
    itemType: 'TEACHER_BOOKLET', teacherId: '12', educationalStage: 'SECONDARY',
    gradeYear: 'THIRD', quantity: 1,
  }), {
    itemType: 'TEACHER_BOOKLET', orientation: null, unitPrice: '40.00',
    teacherId: '12', teacherCommission: '8.00', educationalStage: 'SECONDARY',
    gradeYear: 'THIRD', subjectName: null,
  });
  assertCode(() => resolveStudentOrderItem(booklet, {
    itemType: 'TEACHER_BOOKLET', teacherId: '13', educationalStage: 'SECONDARY', gradeYear: 'THIRD', quantity: 1,
  }), 'BOOK_NOT_OWNED_BY_TEACHER');
  assertCode(() => resolveStudentOrderItem(booklet, {
    itemType: 'TEACHER_BOOKLET', teacherId: '12', educationalStage: 'PRIMARY', gradeYear: 'THIRD', quantity: 1,
  }), 'BOOK_GRADE_MISMATCH');
});

test('category swaps between external books and teacher booklets are rejected', () => {
  assertCode(() => resolveStudentOrderItem(external, {
    itemType: 'TEACHER_BOOKLET', teacherId: '12', educationalStage: 'SECONDARY', gradeYear: 'THIRD', quantity: 1,
  }), 'BOOK_CATEGORY_MISMATCH');
  assertCode(() => resolveStudentOrderItem(booklet, {
    itemType: 'EXTERNAL_BOOK', educationalStage: 'SECONDARY', gradeYear: 'THIRD',
    subjectName: 'Physics', orientation: 'PORTRAIT', quantity: 1,
  }), 'BOOK_CATEGORY_MISMATCH');
});

test('client prices, unsupported orientation, and mismatched external context are rejected', () => {
  assertCode(() => resolveStudentOrderItem(external, {
    itemType: 'EXTERNAL_BOOK', educationalStage: 'SECONDARY', gradeYear: 'THIRD', subjectName: 'Physics',
    orientation: 'PORTRAIT', quantity: 1, unitPrice: '0.01',
  }), 'CLIENT_PRICE_NOT_ALLOWED');
  assertCode(() => resolveStudentOrderItem(external, {
    itemType: 'EXTERNAL_BOOK', educationalStage: 'SECONDARY', gradeYear: 'THIRD', subjectName: 'Physics',
    orientation: 'SQUARE', quantity: 1,
  }), 'BOOK_ORIENTATION_REQUIRED');
  assertCode(() => resolveStudentOrderItem(external, {
    itemType: 'EXTERNAL_BOOK', educationalStage: 'PRIMARY', gradeYear: 'FIRST', subjectName: 'Physics',
    orientation: 'PORTRAIT', quantity: 1,
  }), 'BOOK_GRADE_MISMATCH');
  assertCode(() => resolveStudentOrderItem(external, {
    itemType: 'EXTERNAL_BOOK', educationalStage: 'SECONDARY', gradeYear: 'THIRD', subjectName: 'Math',
    orientation: 'PORTRAIT', quantity: 1,
  }), 'BOOK_SUBJECT_MISMATCH');
});
