import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createBook, write } from '../src/services.js';

function createFakePool() {
  const keys = new Map();
  const books = [];
  let nextBookId = 1;
  let createCalls = 0;

  const client = {
    async query(sql, params = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(normalized)) return { rows: [], rowCount: 0 };
      if (normalized.startsWith('INSERT INTO idempotency_keys')) {
        const [key, requestHash] = params;
        if (keys.has(key)) return { rows: [], rowCount: 0 };
        keys.set(key, { request_hash: requestHash, response: null });
        return { rows: [], rowCount: 1 };
      }
      if (normalized.startsWith('SELECT * FROM idempotency_keys')) {
        const row = keys.get(params[0]);
        return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
      }
      if (normalized.startsWith('UPDATE idempotency_keys SET response=')) {
        keys.get(params[0]).response = JSON.parse(params[1]);
        return { rows: [], rowCount: 1 };
      }
      if (normalized.startsWith('INSERT INTO books(title, description, educational_stage, grade_year, booklet_kind')) {
        createCalls++;
        const [title, description, stage, grade, portraitPrice, landscapePrice, subjectName] = params;
        const book = {
          id: nextBookId++, title, description, educational_stage: stage, grade_year: grade,
          booklet_kind: 'EXTERNAL', external_portrait_price: portraitPrice,
          external_landscape_price: landscapePrice, subject_name: subjectName, is_active: true,
        };
        books.push(book);
        return { rows: [book], rowCount: 1 };
      }
      if (normalized.startsWith('INSERT INTO logs(')) return { rows: [], rowCount: 1 };
      throw new Error(`Unexpected SQL in idempotency test: ${normalized}`);
    },
    release() {},
  };
  return {
    books,
    get createCalls() { return createCalls; },
    async connect() { return client; },
  };
}

test('external book creation sends an idempotency key and duplicate submissions return one created book', async () => {
  const page = await readFile(new URL('../src/app/books/page.tsx', import.meta.url), 'utf8');
  const apiClient = await readFile(new URL('../src/lib/api.ts', import.meta.url), 'utf8');
  assert.match(page, /key \? \{ key \} : \{\}/, 'book create form must pass its idempotency key');
  assert.match(page, /createRequestRef\.current\.key/, 'same create payload must retain its key for retries');
  assert.match(apiClient, /headers\['idempotency-key'\] = opts\.key/, 'API client must send the key as a request header');

  const pool = createFakePool();
  const body = {
    title: 'Physics Workbook', bookletKind: 'EXTERNAL', educationalStage: 'SECONDARY',
    gradeYear: 'THIRD', subjectName: 'Physics', portraitPrice: '25.00', landscapePrice: '30.00',
  };
  const key = 'external-book-create-0001';
  const payload = { apiPath: 'books', b: body, uid: 'staff-1' };
  const create = client => createBook(client, body, 'staff@example.test', 'STAFF');

  const first = await write(pool, key, payload, create);
  const duplicate = await write(pool, key, payload, create);
  assert.equal(first.id, 1);
  assert.deepEqual(duplicate, first);
  assert.equal(pool.createCalls, 1, 'replayed request must not execute book creation twice');
  assert.equal(pool.books.length, 1);

  await assert.rejects(
    write(pool, key, { ...payload, b: { ...body, title: 'Different book' } }, create),
    error => error.code === 'IDEMPOTENCY_KEY_REUSED'
  );
  assert.equal(pool.createCalls, 1, 'reusing a key for a different request must be rejected');
  assert.equal(pool.books.length, 1);
});
