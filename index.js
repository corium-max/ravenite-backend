import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { pool, query } from './db.js';
import { initDb, seedAdmin } from './initdb.js';
import authRoutes from './routes/auth.js';
import listingRoutes from './routes/listings.js';
import ownerRoutes from './routes/owners.js';
import uploadRoutes from './routes/uploads.js';
import publicRoutes from './routes/public.js';

const PORT = Number(process.env.PORT) || 4000;

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error('JWT_SECRET must be set in .env and be at least 32 characters long.');
  process.exit(1);
}

const app = express();
if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1); // correct IPs for rate limiting behind a host's proxy

const allowedOrigins = (process.env.CLIENT_ORIGINS || 'http://localhost:5173')
  .split(',').map((s) => s.trim()).filter(Boolean);

app.use(helmet());
app.use(cors({ origin: (origin, cb) => cb(null, !origin || allowedOrigins.includes(origin)) }));
app.use(express.json({ limit: '100kb' }));

app.get('/api/health', async (_req, res) => {
  try {
    await query('SELECT 1');
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false });
  }
});

app.use('/api/public', publicRoutes); // no sign-in needed: the public website
app.use('/api/auth', authRoutes);
app.use('/api/listings', listingRoutes);
app.use('/api/owners', ownerRoutes);
app.use('/api/uploads', uploadRoutes);

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

async function start() {
  try {
    await initDb();     // creates tables if they do not exist
    await seedAdmin();  // creates the first admin once
    const server = app.listen(PORT, () => console.log(`API running on http://localhost:${PORT}`));

    const shutdown = () => server.close(async () => { await pool.end(); process.exit(0); });
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  } catch (err) {
    console.error('Failed to start:', err.message);
    process.exit(1);
  }
}

start();