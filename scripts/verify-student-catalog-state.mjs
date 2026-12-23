import assert from 'node:assert/strict';
import pg from 'pg';
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  const migration = await client.query("SELECT count(*)::int AS applied FROM schema_migrations WHERE version='017_student_order_catalog_separation.sql'");
  assert.equal(migration.rows[0].applied, 1, 'catalog migration 017 must be recorded');
  const books = (await client.query(`
    SELECT booklet_kind, count(*)::int AS count,
           count(*) FILTER (WHERE owner_teacher_id IS NOT NULL)::int AS owned,
           count(*) FILTER (WHERE educational_stage IS NULL OR grade_year IS NULL)::int AS missing_grade,
           count(*) FILTER (WHERE booklet_kind='EXTERNAL' AND (owner_teacher_id IS NOT NULL OR EXISTS (SELECT 1 FROM teacher_books tb WHERE tb.book_id=books.id)))::int AS external_contaminated
    FROM books GROUP BY booklet_kind ORDER BY booklet_kind`)).rows;
  assert.ok(books.every(row => row.external_contaminated === 0), 'external category contains teacher-owned/agreement records');
  const items = (await client.query(`
    SELECT item_type, count(*)::int AS count,
           count(*) FILTER (WHERE item_type='EXTERNAL_BOOK' AND teacher_id IS NOT NULL)::int AS external_teacher_linked,
           count(*) FILTER (WHERE item_type='TEACHER_BOOKLET' AND teacher_id IS NULL)::int AS booklet_missing_teacher
    FROM student_order_items GROUP BY item_type ORDER BY item_type`)).rows;
  assert.ok(items.every(row => row.external_teacher_linked === 0 && row.booklet_missing_teacher === 0), 'persisted order item type/teacher context mismatch');
  const commissions = await client.query(`
    SELECT count(*)::int AS commissions,
           count(*) FILTER (WHERE soi.item_type <> 'TEACHER_BOOKLET')::int AS non_booklet_commissions
    FROM teacher_commissions tc JOIN student_order_items soi ON soi.id=tc.student_order_item_id`);
  assert.equal(commissions.rows[0].non_booklet_commissions, 0);
  console.log(JSON.stringify({ migration017: 'APPLIED', books, studentOrderItems: items, commissions: commissions.rows[0] }, null, 2));
} finally { await client.end(); }
