import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { hashPassword } from '../src/services.js';

const { Client } = pg;
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required');
const sessionSecret = process.env.SESSION_SECRET || 'student-order-catalog-verification-secret-2026';
if (sessionSecret.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters');

// PostgreSQL's current application role cannot CREATE DATABASE. Keep every
// fixture and order write inside one transaction and always roll it back.
const client = new Client({ connectionString: databaseUrl });
await client.connect();
await client.query('BEGIN');
await client.query('SAVEPOINT student_order_catalog_verification');
let connectionNumber = 0;
const pool = {
  async query(...args) { return client.query(...args); },
  async connect() {
    const savepoint = `student_order_api_write_${++connectionNumber}`;
    await client.query(`SAVEPOINT ${savepoint}`);
    let released = false;
    return {
      async query(sql, params) {
        const command = String(sql).trim().toUpperCase();
        if (command === 'BEGIN') return { rows: [], rowCount: 0 };
        if (command === 'COMMIT') return client.query(`RELEASE SAVEPOINT ${savepoint}`);
        if (command === 'ROLLBACK') {
          await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
          return client.query(`RELEASE SAVEPOINT ${savepoint}`);
        }
        return client.query(sql, params);
      },
      release: async () => {
        if (released) return;
        released = true;
      },
    };
  },
  async end() {},
};
let backend;
let sessionCookie;
let checks = 0;
const pass = () => { checks++; };
const expectHttpCode = async (pathParts, payload, code) => {
  const response = await backend.handleApiRequest(new Request('http://localhost/api/v1/student-orders', {
    method: 'POST',
    headers: { cookie: sessionCookie, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    body: JSON.stringify(payload),
  }), pathParts);
  assert.equal(response.status, 422, `${code}: got HTTP ${response.status}, ${JSON.stringify(response.body)}`);
  assert.equal(response.body.error.code, code, `${code}: error code mismatch`);
  pass();
};

try {
  const migration = await client.query(
    "SELECT 1 FROM schema_migrations WHERE version='017_student_order_catalog_separation.sql'"
  );
  assert.equal(migration.rowCount, 1, 'catalog migration 017 must be applied before API verification');
  process.env.DATABASE_URL = databaseUrl;
  process.env.SESSION_SECRET = sessionSecret;
  globalThis.__kayanPool = pool;
  backend = await import('../src/lib/next-backend.js');

  const marker = randomUUID();
  const teacherA = (await client.query('INSERT INTO teachers(name) VALUES($1) RETURNING id', [`${marker} Teacher A`])).rows[0].id;
  const teacherB = (await client.query('INSERT INTO teachers(name) VALUES($1) RETURNING id', [`${marker} Teacher B`])).rows[0].id;
  const externalId = (await client.query(
    `INSERT INTO books(title, booklet_kind, educational_stage, grade_year, subject_name,
       external_portrait_price, external_landscape_price)
     VALUES($1, 'EXTERNAL', 'SECONDARY', 'THIRD', 'Physics', 25.00, 30.00) RETURNING id`,
    [`${marker} External Physics`]
  )).rows[0].id;
  const bookletA = (await client.query(
    `INSERT INTO books(title, owner_teacher_id, selling_price, library_price, teacher_commission,
       educational_stage, grade_year, booklet_kind)
     VALUES($1, $2, 40.00, 32.00, 8.00, 'SECONDARY', 'THIRD', 'TEACHER_BOOKLET') RETURNING id`,
    [`${marker} A Physics`, teacherA]
  )).rows[0].id;
  const bookletB = (await client.query(
    `INSERT INTO books(title, owner_teacher_id, selling_price, library_price, teacher_commission,
       educational_stage, grade_year, booklet_kind)
     VALUES($1, $2, 50.00, 44.00, 6.00, 'PREPARATORY', 'SECOND', 'TEACHER_BOOKLET') RETURNING id`,
    [`${marker} B Math`, teacherB]
  )).rows[0].id;
  await client.query(
    `INSERT INTO teacher_books(teacher_id, book_id, library_price, student_sell_price, teacher_commission_per_copy)
     VALUES($1,$3,32.00,40.00,8.00),($2,$4,44.00,50.00,6.00)`,
    [teacherA, teacherB, bookletA, bookletB]
  );
  await client.query("INSERT INTO settings(key,value,description) VALUES('free_print_unit_price','1.25','verification') ON CONFLICT(key) DO UPDATE SET value='1.25'");
  await client.query('INSERT INTO users(username,password_hash,role,display_name) VALUES($1,$2,$3,$4)',
    [`verify_${marker.replaceAll('-', '')}`, hashPassword('catalog-verify-password'), 'STAFF', 'Catalog Verification']);

  const login = await backend.handleApiRequest(new Request('http://localhost/api/v1/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: `verify_${marker.replaceAll('-', '')}`, password: 'catalog-verify-password' }),
  }), ['auth', 'login']);
  assert.equal(login.status, 200, `verification login failed: ${JSON.stringify(login.body)}`);
  sessionCookie = login.setCookie.split(';')[0];
  pass();

  const externalCatalog = await backend.handleApiRequest(new Request('http://localhost/api/v1/student-order-catalog/external', {
    headers: { cookie: sessionCookie },
  }), ['student-order-catalog', 'external']);
  assert.equal(externalCatalog.status, 200);
  assert.deepEqual(externalCatalog.body.data.map(book => String(book.id)), [String(externalId)]);
  assert.ok(externalCatalog.body.data.every(book => book.booklet_kind === 'EXTERNAL' && book.owner_teacher_id == null));
  pass();

  const grades = await backend.handleApiRequest(new Request(`http://localhost/api/v1/student-order-catalog/teacher-booklet-grades?teacherId=${teacherA}`, {
    headers: { cookie: sessionCookie },
  }), ['student-order-catalog', 'teacher-booklet-grades']);
  assert.deepEqual(grades.body.data, [{ educational_stage: 'SECONDARY', grade_year: 'THIRD' }]);
  pass();
  const bookletCatalog = await backend.handleApiRequest(new Request(`http://localhost/api/v1/student-order-catalog/teacher-booklets?teacherId=${teacherA}&stage=SECONDARY&grade=THIRD`, {
    headers: { cookie: sessionCookie },
  }), ['student-order-catalog', 'teacher-booklets']);
  assert.deepEqual(bookletCatalog.body.data.map(book => String(book.id)), [String(bookletA)]);
  assert.ok(bookletCatalog.body.data.every(book => String(book.owner_teacher_id) === String(teacherA)));
  pass();

  const base = { studentName: `${marker} Student`, studentPhone: '01012345678', guardianPhone: '01087654321' };
  const external = { bookId: String(externalId), itemType: 'EXTERNAL_BOOK', educationalStage: 'SECONDARY', gradeYear: 'THIRD', subjectName: 'Physics', orientation: 'LANDSCAPE', quantity: 2 };
  const itemA = { bookId: String(bookletA), itemType: 'TEACHER_BOOKLET', teacherId: String(teacherA), educationalStage: 'SECONDARY', gradeYear: 'THIRD', quantity: 2 };
  const itemB = { bookId: String(bookletB), itemType: 'TEACHER_BOOKLET', teacherId: String(teacherB), educationalStage: 'PREPARATORY', gradeYear: 'SECOND', quantity: 1 };

  await expectHttpCode(['student-orders'], { ...base, items: [{ ...external, itemType: 'TEACHER_BOOKLET', teacherId: String(teacherA) }] }, 'BOOK_CATEGORY_MISMATCH');
  await expectHttpCode(['student-orders'], { ...base, items: [{ ...itemA, itemType: 'EXTERNAL_BOOK', subjectName: 'Physics', orientation: 'PORTRAIT' }] }, 'BOOK_CATEGORY_MISMATCH');
  await expectHttpCode(['student-orders'], { ...base, items: [{ ...itemA, teacherId: String(teacherB) }] }, 'BOOK_NOT_OWNED_BY_TEACHER');
  await expectHttpCode(['student-orders'], { ...base, items: [{ ...itemA, gradeYear: 'SECOND' }] }, 'BOOK_GRADE_MISMATCH');
  await expectHttpCode(['student-orders'], { ...base, items: [{ ...external, orientation: 'SQUARE' }] }, 'BOOK_ORIENTATION_REQUIRED');
  await expectHttpCode(['student-orders'], { ...base, items: [{ ...itemA, sellingPrice: '0.01' }] }, 'CLIENT_PRICE_NOT_ALLOWED');
  assert.equal(Number((await client.query('SELECT count(*) FROM student_orders WHERE student_name=$1', [base.studentName])).rows[0].count), 0);
  pass();

  const mixed = await backend.handleApiRequest(new Request('http://localhost/api/v1/student-orders', {
    method: 'POST', headers: { cookie: sessionCookie, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    body: JSON.stringify({ ...base, items: [external, itemA, itemB], freePrinting: [{ description: 'Three independent sheets', quantity: 3 }] }),
  }), ['student-orders']);
  assert.equal(mixed.status, 201, `mixed order failed: ${JSON.stringify(mixed.body)}`);
  const orderId = mixed.body.data.id;
  const total = await client.query('SELECT total FROM v_student_orders WHERE id=$1', [orderId]);
  assert.equal(total.rows[0].total, '193.75');
  pass();

  const items = (await client.query(
    `SELECT item_type, teacher_id, quantity, unit_sell_price, teacher_commission_per_copy,
            educational_stage, grade_year, subject_name, orientation
     FROM student_order_items WHERE student_order_id=$1 ORDER BY id`, [orderId]
  )).rows;
  assert.deepEqual(items.map(row => [row.item_type, row.teacher_id == null ? null : String(row.teacher_id), row.quantity, row.unit_sell_price]), [
    ['EXTERNAL_BOOK', null, 2, '30.00'],
    ['TEACHER_BOOKLET', String(teacherA), 2, '40.00'],
    ['TEACHER_BOOKLET', String(teacherB), 1, '50.00'],
  ]);
  assert.equal(items[0].orientation, 'LANDSCAPE');
  assert.equal(items[2].educational_stage, 'PREPARATORY');
  pass();

  const free = (await client.query('SELECT quantity, unit_price, description FROM student_order_free_printing WHERE student_order_id=$1', [orderId])).rows;
  assert.deepEqual(free, [{ quantity: 3, unit_price: '1.25', description: 'Three independent sheets' }]);
  const commissions = (await client.query(
    `SELECT tc.teacher_id, tc.quantity, tc.commission_per_copy, tc.total_amount
     FROM teacher_commissions tc JOIN student_order_items soi ON soi.id=tc.student_order_item_id
     WHERE soi.student_order_id=$1 ORDER BY tc.teacher_id`, [orderId]
  )).rows;
  assert.deepEqual(commissions.map(row => [String(row.teacher_id), row.quantity, row.commission_per_copy, row.total_amount]), [
    [String(teacherA), 2, '8.00', '16.00'], [String(teacherB), 1, '6.00', '6.00'],
  ]);
  pass();

  const detail = await backend.handleApiRequest(new Request(`http://localhost/api/v1/student-orders/${orderId}`, {
    headers: { cookie: sessionCookie },
  }), ['student-orders', String(orderId)]);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.data.items[0].item_type, 'EXTERNAL_BOOK');
  assert.equal(detail.body.data.items[1].item_type, 'TEACHER_BOOKLET');
  pass();
  console.log(`PASS: ${checks} direct authenticated API/database assertions; 6 invalid requests were rejected with zero persisted orders; mixed order total ${total.rows[0].total}, ${items.length} correctly classified items, 2 teacher commissions, and independent free printing.`);
} finally {
  if (backend?.pool) await backend.pool.end().catch(() => {});
  await client.query('ROLLBACK').catch(() => {});
  await client.end();
}
