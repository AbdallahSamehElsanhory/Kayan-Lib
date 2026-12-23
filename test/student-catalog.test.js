import test from 'node:test';
import assert from 'node:assert/strict';
import {
  listStudentOrderExternalBooks,
  listStudentOrderTeacherBookletGrades,
  listStudentOrderTeacherBooklets,
} from '../src/stage2.js';

function captureDb(rows = []) {
  const calls = [];
  return {
    calls,
    async query(sql, params = []) {
      calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
      return { rows };
    },
  };
}

test('external student catalog is independently constrained to ownerless external books', async () => {
  const db = captureDb([{ id: '90', title: 'External title', booklet_kind: 'EXTERNAL', owner_teacher_id: null }]);
  const rows = await listStudentOrderExternalBooks(db, new URLSearchParams({ stage: 'SECONDARY', grade: 'THIRD', subject: 'Physics' }));

  assert.equal(rows[0].booklet_kind, 'EXTERNAL');
  assert.match(db.calls[0].sql, /b\.booklet_kind = 'EXTERNAL'/);
  assert.match(db.calls[0].sql, /b\.owner_teacher_id IS NULL/);
  assert.match(db.calls[0].sql, /NOT EXISTS \(SELECT 1 FROM teacher_books/);
  assert.deepEqual(db.calls[0].params, ['SECONDARY', 'THIRD', 'Physics']);
});

test('teacher booklet grade choices require one active teacher and active owned agreement', async () => {
  const db = captureDb([{ educational_stage: 'SECONDARY', grade_year: 'THIRD' }]);
  const grades = await listStudentOrderTeacherBookletGrades(db, '12');

  assert.deepEqual(grades, [{ educational_stage: 'SECONDARY', grade_year: 'THIRD' }]);
  assert.match(db.calls[0].sql, /b\.booklet_kind='TEACHER_BOOKLET'/);
  assert.match(db.calls[0].sql, /b\.owner_teacher_id=\$1/);
  assert.match(db.calls[0].sql, /tb\.teacher_id=t\.id AND tb\.is_active=true/);
  assert.match(db.calls[0].sql, /t\.is_active=true/);
  assert.deepEqual(db.calls[0].params, ['12']);
});

test('teacher booklet choices are filtered by the exact selected stage and grade', async () => {
  const db = captureDb([{ id: '101', title: 'Teacher booklet', educational_stage: 'SECONDARY', grade_year: 'THIRD' }]);
  const rows = await listStudentOrderTeacherBooklets(db, '12', 'SECONDARY', 'THIRD');

  assert.equal(rows[0].id, '101');
  assert.match(db.calls[0].sql, /b\.educational_stage=\$2/);
  assert.match(db.calls[0].sql, /b\.grade_year=\$3/);
  assert.deepEqual(db.calls[0].params, ['12', 'SECONDARY', 'THIRD']);
});
