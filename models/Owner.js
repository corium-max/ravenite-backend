import { query } from '../db.js';

export const isUuid = (v) =>
  typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export const Owner = {
  toApi: (o) => ({
    id: o.id,
    name: o.name,
    email: o.email ?? '',
    phone: o.phone,
    verification: o.verification,
    consent: Boolean(o.consent_at),
    listings: Number(o.listing_count ?? 0),
    userId: o.user_id ?? null,
  }),

  async list() {
    const { rows } = await query(
      `SELECT o.*, (SELECT COUNT(*) FROM listings l WHERE l.owner_id = o.id) AS listing_count
         FROM owners o
        ORDER BY LOWER(o.name)`,
    );
    return rows;
  },

  async findById(id) {
    if (!isUuid(id)) return null;
    const { rows } = await query('SELECT * FROM owners WHERE id = $1', [id]);
    return rows[0] ?? null;
  },

  async findByUserId(userId) {
    const { rows } = await query('SELECT * FROM owners WHERE user_id = $1 LIMIT 1', [userId]);
    return rows[0] ?? null;
  },

  async create({ name, email, phone, consent, userId }) {
    const { rows } = await query(
      `INSERT INTO owners (name, email, phone, consent_at, user_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [name, email || null, phone, consent ? new Date() : null, userId || null],
    );
    return rows[0];
  },
};