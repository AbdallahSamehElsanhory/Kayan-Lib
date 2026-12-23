import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

async function translations() {
  const entries = JSON.parse(await read('../src/lib/translations.json'));
  return Object.fromEntries(entries.map(entry => [entry.key, entry]));
}

test('teacher-owned booklet labels use booklet terminology without changing external books', async () => {
  const labels = await translations();
  assert.equal(labels.tabBooks.ar, 'مذكرات المدرس');
  assert.equal(labels.tabBooks.en, 'Teacher Booklets');
  assert.equal(labels.teacherBookletLabel.ar, 'المذكرة');
  assert.equal(labels.teacherBookletLabel.en, 'Teacher booklet');
  assert.equal(labels.externalBooksSection.ar, 'الكتب الخارجية');
  assert.equal(labels.externalBooksSection.en, 'External books');
});

test('teacher order, commission, and inventory reports use مذكرة terminology', async () => {
  const paths = [
    '../src/app/teachers/page.tsx',
    '../src/app/teacher-orders/page.tsx',
    '../src/lib/next-backend.js',
    '../src/teacher-reports.js',
    '../src/reports.js',
    '../src/stage2.js',
    '../src/services.js',
  ];
  const content = (await Promise.all(paths.map(read))).join('\n');
  assert.doesNotMatch(content, /كراسة|كراسات/);
});

test('teacher detail omits the six-card summary and uses a 132px inner sidebar', async () => {
  const page = await read('../src/app/teachers/page.tsx');
  const detail = page.split(') : selectedId && detail ? (')[1]?.split(') : (')[0] || '';

  assert.ok(detail, 'selected-teacher detail branch exists');
  assert.doesNotMatch(detail, /kpiTeacherDebtNote|kpiUnallocatedNote|kpiCashBalanceNote|kpiConfirmedCommNote|kpiPendingCommNote/);
  assert.match(detail, /lg:grid-cols-\[132px_minmax\(0,1fr\)\]/);
  assert.match(detail, /!p-3 sm:!p-3\.5/);
});
