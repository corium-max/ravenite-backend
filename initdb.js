import { pool } from './db.js';
import { User, normalizeEmail, passwordProblem } from './models/User.js';

/* Add every new table here as we build each feature.
   CREATE TABLE IF NOT EXISTS never changes an existing table, so for later changes
   add lines such as: ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT; */
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS users (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name           TEXT        NOT NULL,
    email          TEXT        NOT NULL,
    password_hash  TEXT        NOT NULL,
    role           TEXT        NOT NULL DEFAULT 'owner' CHECK (role IN ('admin', 'owner')),
    is_active      BOOLEAN     NOT NULL DEFAULT TRUE,
    token_version  INTEGER     NOT NULL DEFAULT 0,
    last_login_at  TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_idx ON users (LOWER(email));
`;

export async function initDb() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Stops two server instances starting together from racing to create tables.
    await client.query('SELECT pg_advisory_xact_lock(727274)');
    await client.query(SCHEMA);
    await client.query('COMMIT');
    console.log('Database ready: tables checked.');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function seedAdmin() {
  const email = normalizeEmail(process.env.ADMIN_EMAIL);
  if (!email) throw new Error('ADMIN_EMAIL is not set in .env');

  if (await User.findByEmail(email)) {
    console.log(`Admin ${email} already exists.`);
    return;
  }

  const password = process.env.ADMIN_PASSWORD;
  if (!password) throw new Error('ADMIN_PASSWORD is not set in .env (needed to create the first admin)');
  const problem = passwordProblem(password, email);
  if (problem) throw new Error(`ADMIN_PASSWORD is not allowed: ${problem}`);

  await User.create({
    name: process.env.ADMIN_NAME?.trim() || 'Ravenite Admin',
    email,
    password,
    role: 'admin',
  });
  console.log(`Created admin ${email}. You can now remove ADMIN_PASSWORD from .env.`);
}