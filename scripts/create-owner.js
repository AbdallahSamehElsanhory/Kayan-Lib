import { randomBytes, scryptSync } from 'node:crypto';
import pg from 'pg';

const { OWNER_USERNAME: name, OWNER_PASSWORD: pass, OWNER_DISPLAY_NAME: displayName, DATABASE_URL } = process.env;
if (!DATABASE_URL) {
  console.error('Error: DATABASE_URL is required.');
  process.exit(1);
}
if (!name || !pass || pass.length < 10) {
  console.error('Error: Set OWNER_USERNAME and OWNER_PASSWORD (10+ characters).');
  process.exit(1);
}

const salt = randomBytes(16).toString('hex');
const hash = `${salt}:${scryptSync(pass, salt, 32).toString('hex')}`;
const db = new pg.Client({ connectionString: DATABASE_URL });
await db.connect();

try {
  // Works both before and after migration 007 (display_name optional)
  const hasDisplayName = (await db.query(
    `SELECT 1 FROM information_schema.columns WHERE table_name='users' AND column_name='display_name'`
  )).rowCount > 0;

  if (hasDisplayName) {
    await db.query(
      `INSERT INTO users(username, password_hash, role, display_name) VALUES($1, $2, 'OWNER', $3)`,
      [name.trim(), hash, displayName?.trim() || name.trim()]
    );
  } else {
    await db.query(
      `INSERT INTO users(username, password_hash, role) VALUES($1, $2, 'OWNER')`,
      [name.trim(), hash]
    );
  }
  console.log(`Owner account "${name.trim()}" created successfully.`);
} catch (err) {
  if (err.code === '23505') {
    console.error(`Error: Username "${name.trim()}" already exists.`);
  } else {
    console.error('Error creating owner:', err.message);
  }
  process.exitCode = 1;
} finally {
  await db.end();
}
