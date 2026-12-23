import pg from 'pg';

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
try {
  await client.connect();
  const target = (await client.query('SELECT current_database() AS database, current_setting(\'server_version\') AS server_version')).rows[0];
  console.log(`PostgreSQL ${target.server_version}; database=${target.database}`);
  const applied = (await client.query('SELECT version FROM schema_migrations ORDER BY version')).rows.map(row => row.version);
  console.log(`Migration ledger: ${applied.join(', ')}`);
  const required = ['012_student_multi_teacher_free_print.sql', '013_teacher_order_fulfillment_notifications.sql', '014_student_order_teacher_backfill_repair.sql'];
  if (!required.every(version => applied.includes(version))) throw new Error('Expected migration versions are missing from the ledger');
  const columns = (await client.query(`
    SELECT table_name, column_name, data_type
    FROM information_schema.columns
    WHERE table_schema='public' AND (
      (table_name='v_student_orders' AND column_name IN ('teacher','cancelled','delivered','total')) OR
      (table_name='v_teacher_orders' AND column_name IN ('telegram_notification_attempted_at','telegram_notification_sent_at','telegram_notification_error'))
    ) ORDER BY table_name, ordinal_position
  `)).rows;
  console.log(`View columns verified: ${columns.map(row => `${row.table_name}.${row.column_name}:${row.data_type}`).join(', ')}`);
  const refs = await client.query(`
    SELECT
      to_regclass('public.student_free_print_cancellations') IS NOT NULL AS cancellations,
      to_regclass('public.student_free_print_deliveries') IS NOT NULL AS deliveries,
      to_regclass('public.v_student_orders') IS NOT NULL AS student_view,
      to_regclass('public.v_teacher_orders') IS NOT NULL AS teacher_view,
      to_regclass('public.idx_student_free_print_deliveries_item') IS NOT NULL AS delivery_index,
      to_regclass('public.idx_student_free_print_cancellations_item') IS NOT NULL AS cancellation_index
  `);
  console.log(`Objects: ${JSON.stringify(refs.rows[0])}`);
  const rows = await client.query(`
    SELECT
      (SELECT count(*) FROM student_order_items WHERE teacher_id IS NULL) AS missing_teacher,
      (SELECT count(*) FROM student_order_items s JOIN teacher_commissions c ON c.student_order_item_id=s.id WHERE s.teacher_id IS DISTINCT FROM c.teacher_id) AS commission_teacher_mismatches
  `);
  console.log(`Historical item consistency: ${JSON.stringify(rows.rows[0])}`);
  const viewChecks = await client.query(`
    SELECT (SELECT count(*) FROM v_student_orders) AS student_orders,
           (SELECT count(*) FROM v_teacher_orders) AS teacher_orders
  `);
  console.log(`Views executable: ${JSON.stringify(viewChecks.rows[0])}`);
} catch (error) {
  console.error(`Database verification failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
