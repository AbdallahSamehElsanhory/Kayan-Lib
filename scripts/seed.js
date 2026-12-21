import { randomBytes, scryptSync } from 'node:crypto';
import pg from 'pg';

const { DATABASE_URL, NODE_ENV } = process.env;
if (!DATABASE_URL) {
  console.error('Error: DATABASE_URL is required.');
  process.exit(1);
}
if (NODE_ENV === 'production' && !process.argv.includes('--force')) {
  console.error('Refusing to run demo seed in production. Pass --force only if you are sure.');
  process.exit(1);
}

const hashPassword = pw => {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(pw, salt, 32).toString('hex')}`;
};

const client = new pg.Client({ connectionString: DATABASE_URL });
await client.connect();

try {
  const existing = Number((await client.query('SELECT count(*) AS c FROM teachers')).rows[0].c);
  if (existing > 0) {
    console.log('Database already contains teachers; skipping seed to avoid duplicates.');
    await client.end();
    process.exit(0);
  }

  await client.query('BEGIN');

  // Demo staff user (password read from env or randomly generated and printed once)
  const demoStaffPassword = process.env.SEED_STAFF_PASSWORD || 'DemoStaff-2026!';
  await client.query(
    `INSERT INTO users(username, password_hash, role, display_name) VALUES($1, $2, 'STAFF', 'موظف تجريبي') ON CONFLICT (username) DO NOTHING`,
    ['staff_demo', hashPassword(demoStaffPassword)]
  );

  // Fictional teachers
  const t1 = (await client.query(
    `INSERT INTO teachers(name, phone_number, notes) VALUES('أ. أحمد محمود (تجريبي)', '01000000001', 'مدرس فيزياء - بيانات تجريبية') RETURNING id`
  )).rows[0].id;
  const t2 = (await client.query(
    `INSERT INTO teachers(name, phone_number, notes) VALUES('أ. سارة علي (تجريبي)', '01000000002', 'مدرسة رياضيات - بيانات تجريبية') RETURNING id`
  )).rows[0].id;

  // Ensure cash accounts
  await client.query('INSERT INTO teacher_accounts(teacher_id) VALUES($1), ($2) ON CONFLICT DO NOTHING', [t1, t2]);

  // Fictional books (each owned by a registered teacher with fixed prices)
  const b1 = (await client.query(
    `INSERT INTO books(title, description, owner_teacher_id, selling_price, library_price, teacher_commission)
     VALUES('مراجعة الفيزياء - الصف الثالث الثانوي', 'مذكرة تجريبية', $1, 65.00, 50.00, 15.00) RETURNING id`,
    [t1]
  )).rows[0].id;
  const b2 = (await client.query(
    `INSERT INTO books(title, description, owner_teacher_id, selling_price, library_price, teacher_commission)
     VALUES('بنك أسئلة الرياضيات - الجبر', 'مذكرة تجريبية', $1, 55.00, 40.00, 15.00) RETURNING id`,
    [t2]
  )).rows[0].id;

  // Pricing agreements
  await client.query(
    `INSERT INTO teacher_books(teacher_id, book_id, library_price, student_sell_price, teacher_commission_per_copy)
     VALUES($1, $3, 50, 65, 15), ($2, $4, 40, 55, 15)`,
    [t1, t2, b1, b2]
  );

  // Teacher order for t1: 500 + 300 + 800 = 1600, payment 1500 allocated 500/300/700 -> debt 100
  const o1 = (await client.query(`INSERT INTO teacher_orders(teacher_id, status, notes, created_by) VALUES($1, 'RECORDED', 'طلب تجريبي 1', 'seed') RETURNING id`, [t1])).rows[0].id;
  const o2 = (await client.query(`INSERT INTO teacher_orders(teacher_id, status, notes, created_by) VALUES($1, 'RECORDED', 'طلب تجريبي 2', 'seed') RETURNING id`, [t1])).rows[0].id;
  const o3 = (await client.query(`INSERT INTO teacher_orders(teacher_id, status, notes, created_by) VALUES($1, 'RECORDED', 'طلب تجريبي 3', 'seed') RETURNING id`, [t1])).rows[0].id;
  await client.query(`UPDATE teacher_orders SET order_number = 'TO-' || id WHERE id IN ($1, $2, $3)`, [o1, o2, o3]);
  await client.query(
    `INSERT INTO teacher_order_items(teacher_order_id, book_id, quantity, unit_price) VALUES($1,$4,10,50), ($2,$4,6,50), ($3,$4,16,50)`,
    [o1, o2, o3, b1]
  );

  const acc1 = (await client.query('SELECT id FROM teacher_accounts WHERE teacher_id = $1', [t1])).rows[0].id;
  const pay1 = (await client.query(
    `INSERT INTO account_transactions(account_id, transaction_type, amount, balance_effect, payment_method, notes, created_by)
     VALUES($1, 'TEACHER_PAYMENT', 1500, 0, 'CASH', 'دفعة تجريبية مجمعة', 'seed') RETURNING id`,
    [acc1]
  )).rows[0].id;
  await client.query(
    `INSERT INTO teacher_order_payments(teacher_order_id, account_transaction_id, amount) VALUES($1,$4,500), ($2,$4,300), ($3,$4,700)`,
    [o1, o2, o3, pay1]
  );

  // Separate cash deposit for t1
  await client.query(
    `INSERT INTO account_transactions(account_id, transaction_type, amount, balance_effect, payment_method, notes, created_by)
     VALUES($1, 'DEPOSIT', 200, 200, 'CASH', 'رصيد نقدي منفصل (تجريبي)', 'seed')`,
    [acc1]
  );

  // Student order for t1: 20 copies * 65 = 1300, commission 20 * 7 = 140 (pending)
  const so1 = (await client.query(
    `INSERT INTO student_orders(teacher_id, student_name, student_phone, status, notes, created_by)
     VALUES($1, 'محمد حسن (تجريبي)', '01100000001', 'RECORDED', 'طلب طالب تجريبي', 'seed') RETURNING id`,
    [t1]
  )).rows[0].id;
  await client.query(`UPDATE student_orders SET order_number = 'SO-' || id WHERE id = $1`, [so1]);
  const soi1 = (await client.query(
    `INSERT INTO student_order_items(student_order_id, book_id, quantity, unit_sell_price, teacher_commission_per_copy)
     VALUES($1, $2, 20, 65, 7) RETURNING id`,
    [so1, b1]
  )).rows[0].id;
  await client.query(
    `INSERT INTO student_order_payments(student_order_id, amount, payment_method, received_by) VALUES($1, 650, 'CASH', 'seed')`,
    [so1]
  );
  await client.query(
    `INSERT INTO student_deliveries(student_order_item_id, quantity, delivered_by) VALUES($1, 10, 'seed')`,
    [soi1]
  );

  await client.query(
    `INSERT INTO logs(event_type, entity_type, entity_id, teacher_id, title, details, created_by)
     VALUES('DEMO_SEED', 'system', NULL, NULL, 'تم تحميل البيانات التجريبية', '{}'::jsonb, 'seed')`
  );

  await client.query('COMMIT');
  console.log('Seed completed with fictional demo data.');
} catch (err) {
  await client.query('ROLLBACK');
  console.error('Seed failed:', err.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
