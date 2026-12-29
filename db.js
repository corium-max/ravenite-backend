import 'dotenv/config';
import pg from 'pg';

const { DATABASE_URL } = process.env;

if (!DATABASE_URL) {
  console.error('DATABASE_URL is missing. Add your Neon connection string to .env');
  process.exit(1);
}

export const pool = new pg.Pool({
  connectionString: DATABASE_URL,
  // Neon strings normally carry ?sslmode=require. If yours does not, force SSL.
  ssl: DATABASE_URL.includes('sslmode=') ? undefined : { rejectUnauthorized: true },
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000, // Neon can take a moment to wake from idle
});

// Neon closes idle connections. Log instead of crashing the server.
pool.on('error', (err) => {
  console.error('Idle database client error:', err.message);
});

export const query = (text, params) => pool.query(text, params);