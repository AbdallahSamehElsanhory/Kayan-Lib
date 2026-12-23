import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  filterExternalBooks,
  resetBookletForGrade,
  resetBookletForTeacher,
  studentOrderItemPayload,
} from '../src/lib/student-order-catalog.js';

const page = await readFile(new URL('../src/app/student-orders/page.tsx', import.meta.url), 'utf8');

test('student order form loads external books and teacher booklets from separate catalogs', () => {
  assert.match(page, /student-order-catalog\/external/);
  assert.match(page, /student-order-catalog\/teacher-booklet-grades/);
  assert.match(page, /student-order-catalog\/teacher-booklets/);
  assert.doesNotMatch(page, /api<any\[]>\('books\?pageSize=200'\)/);
});

test('external catalog filtering excludes booklets and scopes ownerless external books', () => {
  const external = { id: '1', booklet_kind: 'EXTERNAL', owner_teacher_id: null, educational_stage: 'SECONDARY', grade_year: 'THIRD', subject_name: 'Physics' };
  const booklet = { ...external, id: '2', booklet_kind: 'TEACHER_BOOKLET', owner_teacher_id: '5' };
  const otherGrade = { ...external, id: '3', grade_year: 'SECOND' };
  const otherSubject = { ...external, id: '4', subject_name: 'Math' };
  const ownedExternal = { ...external, id: '5', owner_teacher_id: '8' };

  assert.deepEqual(filterExternalBooks([external, booklet, otherGrade, otherSubject, ownedExternal], {
    educationalStage: 'SECONDARY', gradeYear: 'THIRD', subjectName: 'Physics',
  }), [external]);
  assert.match(page, /filterExternalBooks\(externalBooks, row\)/);
});

test('booklet selector uses teacher then grade and resets dependent selections', () => {
  const row = {
    category: 'TEACHER_BOOKLET', bookId: '44', orientation: '', quantity: 1,
    educationalStage: 'SECONDARY', gradeYear: 'THIRD', subjectName: '', teacherId: '12',
  };
  assert.deepEqual(resetBookletForTeacher(row, '13'), {
    ...row, teacherId: '13', educationalStage: '', gradeYear: '', bookId: '',
  });
  assert.deepEqual(resetBookletForGrade(row, 'PREPARATORY|SECOND'), {
    ...row, educationalStage: 'PREPARATORY', gradeYear: 'SECOND', bookId: '',
  });
  assert.match(page, /setBookletTeacher/);
  assert.match(page, /setBookletGrade/);
  assert.match(page, /disabled=\{category === 'TEACHER_BOOKLET' \? !row\.teacherId : !row\.educationalStage\}/);
  assert.match(page, /category === 'TEACHER_BOOKLET' \? !row\.teacherId \|\| !row\.educationalStage \|\| !row\.gradeYear/);
  assert.match(page, /setBookletCatalog\(current => \(\{ \.\.\.current, \[key\]: result\.data \|\| \[\] \}\)\)/);
});

test('order payload includes classification and selected context, without client prices', () => {
  const externalRow = {
    category: 'EXTERNAL', bookId: '1', quantity: 2, educationalStage: 'SECONDARY',
    gradeYear: 'THIRD', subjectName: 'Physics', orientation: 'LANDSCAPE',
  };
  const bookletRow = {
    category: 'TEACHER_BOOKLET', bookId: '2', quantity: 1,
    educationalStage: 'PREPARATORY', gradeYear: 'SECOND', teacherId: '13',
  };

  assert.deepEqual(studentOrderItemPayload(externalRow), {
    bookId: '1', itemType: 'EXTERNAL_BOOK', quantity: 2, educationalStage: 'SECONDARY',
    gradeYear: 'THIRD', subjectName: 'Physics', orientation: 'LANDSCAPE',
  });
  assert.deepEqual(studentOrderItemPayload(bookletRow), {
    bookId: '2', itemType: 'TEACHER_BOOKLET', quantity: 1,
    educationalStage: 'PREPARATORY', gradeYear: 'SECOND', teacherId: '13',
  });
  assert.doesNotMatch(JSON.stringify([externalRow, bookletRow].map(studentOrderItemPayload)), /unitPrice|sellingPrice/);
  assert.match(page, /items: sRows\.map\(studentOrderItemPayload\)/);
});
