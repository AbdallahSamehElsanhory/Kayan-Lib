import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { randomUUID } from 'node:crypto';

const databaseName = `kayan_migration_audit_${randomUUID().replaceAll('-', '')}`;
const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
let audit;
let failed = false;

try {
  await admin.connect();
  await admin.query(`CREATE DATABASE "${databaseName}"`);
  const target = new URL(process.env.DATABASE_URL);
  target.pathname = `/${databaseName}`;
  audit = new pg.Client({ connectionString: target.toString() });
  await audit.connect();
  await audit.query(`CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  const files = readdirSync('db').filter(file => /^\d{3}_.+\.sql$/.test(file)).sort();
  for (const file of files) {
    process.stdout.write(`APPLY ${file} ... `);
    await audit.query(readFileSync(path.join('db', file), 'utf8'));
    await audit.query('INSERT INTO schema_migrations(version) VALUES($1)', [file]);
    process.stdout.write('DONE\n');
  }
  process.stdout.write(`Fresh-database audit passed (${files.length} migrations).\n`);
} catch (error) {
  failed = true;
  process.stderr.write(`Fresh-database audit failed: ${error.message}\n`);
} finally {
  if (audit) await audit.end().catch(() => {});
  if (admin._connected) {
    await admin.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND pid<>pg_backend_pid()', [databaseName]).catch(() => {});
    await admin.query(`DROP DATABASE IF EXISTS "${databaseName}"`).catch(error => {
      failed = true;
      process.stderr.write(`Could not drop audit database: ${error.message}\n`);
    });
    await admin.end().catch(() => {});
  }
}

if (failed) process.exitCode = 1;
