import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

if (!process.env.DATABASE_URL) {
  console.error('Error: DATABASE_URL is required.');
  process.exit(1);
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  const { rows } = await client.query("SELECT to_regclass('public.teachers') IS NOT NULL AS existing");
  if (rows[0].existing) {
    const check = await client.query("SELECT to_regclass('public.student_order_invoice_unique') IS NOT NULL AS current");
    if (!check.rows[0].current) throw new Error('Existing database requires the legacy migrations before using this initializer.');
    console.log('Existing database already initialized.');
  } else {
    const sql = readFileSync(fileURLToPath(new URL('../db/Phase one.sql', import.meta.url)), 'utf8');
    await client.query(sql);
    await client.query("INSERT INTO public.schema_migrations(version) VALUES($1) ON CONFLICT DO NOTHING", ['Phase one.sql']);
    console.log('Database initialized.');
  }
} catch (err) {
  console.error('Migration failed:', err.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
