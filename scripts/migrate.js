import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbDir = path.resolve(__dirname, '../db');
const { DATABASE_URL } = process.env;

if (!DATABASE_URL) {
  console.error('Error: DATABASE_URL is required.');
  process.exit(1);
}

const files = readdirSync(dbDir)
  .filter(f => /^\d{3}_.+\.sql$/.test(f))
  .sort();

const client = new pg.Client({ connectionString: DATABASE_URL });
await client.connect();

try {
  // Ensure tracking table exists even before 007 runs
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);

  const applied = new Set(
    (await client.query('SELECT version FROM schema_migrations')).rows.map(r => r.version)
  );

  // Detect existing database that was migrated manually (001..006 already applied without tracking)
  const hasTeachers = (await client.query(`SELECT to_regclass('public.teachers') AS t`)).rows[0].t !== null;
  const hasRecoveries = (await client.query(`SELECT to_regclass('public.commission_recoveries') AS t`)).rows[0].t !== null;
  if (applied.size === 0 && hasTeachers) {
    console.log('Existing database detected without migration tracking; marking previously applied migrations...');
    const legacyChecks = [
      ['001_baseline.sql', `SELECT to_regclass('public.teachers') IS NOT NULL AS ok`],
      ['002_safeguards.sql', `SELECT to_regclass('public.users') IS NOT NULL AS ok`],
      ['003_commission.sql', `SELECT EXISTS(SELECT 1 FROM pg_proc WHERE proname='add_commission') AS ok`],
      ['004_stage2.sql', `SELECT EXISTS(SELECT 1 FROM pg_proc WHERE proname='guard_delivery') AS ok`],
      ['005_cancellations.sql', `SELECT to_regclass('public.student_cancellations') IS NOT NULL AS ok`],
      ['006_recovery.sql', `SELECT to_regclass('public.commission_recoveries') IS NOT NULL AS ok`],
    ];
    for (const [ver, sql] of legacyChecks) {
      const ok = (await client.query(sql)).rows[0].ok;
      if (ok) {
        await client.query('INSERT INTO schema_migrations(version) VALUES($1) ON CONFLICT DO NOTHING', [ver]);
        applied.add(ver);
      }
    }
    if (hasRecoveries) {
      console.log(`Marked ${applied.size} legacy migrations as applied.`);
    }
  }

  let count = 0;
  for (const file of files) {
    if (applied.has(file)) {
      console.log(`SKIP  ${file} (already applied)`);
      continue;
    }
    const sql = readFileSync(path.join(dbDir, file), 'utf8');
    console.log(`APPLY ${file} ...`);
    await client.query(sql);
    await client.query('INSERT INTO schema_migrations(version) VALUES($1) ON CONFLICT DO NOTHING', [file]);
    count++;
    console.log(`DONE  ${file}`);
  }
  console.log(count ? `Successfully applied ${count} migration(s).` : 'Database is already up to date.');
} catch (err) {
  console.error('Migration failed:', err.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
