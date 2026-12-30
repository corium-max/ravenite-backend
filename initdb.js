import { pool } from './db.js';
import { User, normalizeEmail, passwordProblem } from './models/User.js';
import { OWNER_VERIFICATION, STATUSES } from './constants.js';

const sqlList = (values) => values.map((v) => `'${v}'`).join(', ');

/* Add every new table here as we build each feature.
   CREATE TABLE IF NOT EXISTS never changes an existing table, so for later changes
   add lines such as: ALTER TABLE listings ADD COLUMN IF NOT EXISTS something TEXT; */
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

  -- People who own the homes. These are contact records; user_id optionally links
  -- an owner to a login account later.
  CREATE TABLE IF NOT EXISTS owners (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name          TEXT        NOT NULL,
    email         TEXT,
    phone         TEXT        NOT NULL,
    verification  TEXT        NOT NULL DEFAULT 'Not submitted'
                  CHECK (verification IN (${sqlList(OWNER_VERIFICATION)})),
    consent_at    TIMESTAMPTZ,
    user_id       UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE UNIQUE INDEX IF NOT EXISTS owners_phone_digits_idx
    ON owners ((regexp_replace(phone, '\\D', '', 'g')));

  CREATE SEQUENCE IF NOT EXISTS listing_seq START 1;

  CREATE TABLE IF NOT EXISTS listings (
    id               TEXT PRIMARY KEY DEFAULT 'RH-' || LPAD(nextval('listing_seq')::text, 4, '0'),
    title            TEXT        NOT NULL,
    purpose          TEXT        NOT NULL CHECK (purpose IN ('sale', 'rent', 'commercial')),
    property_type    TEXT        NOT NULL,
    neighbourhood    TEXT        NOT NULL,
    address          TEXT        NOT NULL DEFAULT '',
    price            BIGINT      NOT NULL DEFAULT 0 CHECK (price >= 0),
    price_period     TEXT        NOT NULL DEFAULT 'once' CHECK (price_period IN ('once', 'month')),
    negotiable       BOOLEAN     NOT NULL DEFAULT FALSE,
    no_commission    BOOLEAN     NOT NULL DEFAULT TRUE,
    deposit          BIGINT      CHECK (deposit IS NULL OR deposit >= 0),
    service_charge   BIGINT      CHECK (service_charge IS NULL OR service_charge >= 0),
    bedrooms         INTEGER     NOT NULL DEFAULT 0,
    bathrooms        INTEGER     NOT NULL DEFAULT 0,
    area_sqm         INTEGER     NOT NULL DEFAULT 0,
    parking_spaces   INTEGER     NOT NULL DEFAULT 0,
    features         TEXT[]      NOT NULL DEFAULT '{}',
    pet_policy       TEXT        NOT NULL DEFAULT 'not_specified',
    description      TEXT        NOT NULL DEFAULT '',
    photos           TEXT[]      NOT NULL DEFAULT '{}',
    status           TEXT        NOT NULL DEFAULT 'Draft' CHECK (status IN (${sqlList(STATUSES)})),
    owner_id         UUID        NOT NULL REFERENCES owners(id) ON DELETE RESTRICT,
    featured         BOOLEAN     NOT NULL DEFAULT FALSE,
    views            INTEGER     NOT NULL DEFAULT 0,
    created_by       UUID        REFERENCES users(id) ON DELETE SET NULL,
    listed_at        TIMESTAMPTZ,
    expires_at       TIMESTAMPTZ,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS listings_status_idx        ON listings (status);
  CREATE INDEX IF NOT EXISTS listings_purpose_idx       ON listings (purpose);
  CREATE INDEX IF NOT EXISTS listings_neighbourhood_idx ON listings (neighbourhood);
  CREATE INDEX IF NOT EXISTS listings_owner_idx         ON listings (owner_id);
  CREATE INDEX IF NOT EXISTS listings_created_idx       ON listings (created_at DESC);

  -- Price changes and status changes, with who made them and when.
  CREATE TABLE IF NOT EXISTS listing_history (
    id          BIGSERIAL PRIMARY KEY,
    listing_id  TEXT        NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
    kind        TEXT        NOT NULL CHECK (kind IN ('price', 'status')),
    old_value   TEXT,
    new_value   TEXT,
    actor       TEXT        NOT NULL DEFAULT 'System',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS listing_history_listing_idx ON listing_history (listing_id, created_at DESC);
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