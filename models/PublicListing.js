import { query } from '../db.js';
import { CATEGORY_TYPES, PUBLIC_STATUSES } from '../constants.js';

const SELECT = `
  SELECT l.*, o.verification AS owner_verification
    FROM listings l
    JOIN owners o ON o.id = l.owner_id`;

const ORDER = 'ORDER BY COALESCE(l.listed_at, l.created_at) DESC, l.id DESC';

export const PUBLIC_CATEGORIES = ['all', 'commercial', ...Object.keys(CATEGORY_TYPES)];

const TYPE_TO_CATEGORY = Object.fromEntries(
  Object.entries(CATEGORY_TYPES).flatMap(([slug, types]) => types.map((t) => [t, slug])),
);

export const PublicListing = {
  /** category: all (homes for sale and rent) | commercial | bungalows | apartments | ... ; type: sale | rent */
  async list({ category = 'all', type, limit = 60 } = {}) {
    const params = [PUBLIC_STATUSES];
    const where = ['l.status = ANY($1)'];

    if (category === 'commercial') {
      where.push(`l.purpose = 'commercial'`);
    } else {
      where.push(`l.purpose IN ('sale', 'rent')`);
      if (CATEGORY_TYPES[category]) {
        params.push(CATEGORY_TYPES[category]);
        where.push(`l.property_type = ANY($${params.length})`);
      }
    }
    if (type === 'sale') where.push(`l.price_period = 'once'`);
    if (type === 'rent') where.push(`l.price_period = 'month'`);

    params.push(limit);
    const { rows } = await query(
      `${SELECT} WHERE ${where.join(' AND ')} ${ORDER} LIMIT $${params.length}`,
      params,
    );
    return rows;
  },

  async findById(id) {
    const { rows } = await query(`${SELECT} WHERE l.id = $1 AND l.status = ANY($2)`, [id, PUBLIC_STATUSES]);
    return rows[0] ?? null;
  },

  async counts() {
    const { rows } = await query(
      `SELECT purpose, property_type, price_period, COUNT(*)::int AS n
         FROM listings WHERE status = ANY($1)
        GROUP BY purpose, property_type, price_period`,
      [PUBLIC_STATUSES],
    );
    const counts = {
      bungalows: 0, apartments: 0, townhouses: 0, maisonettes: 0, villas: 0,
      commercial: 0, rent: 0, sale: 0,
    };
    for (const r of rows) {
      if (r.purpose === 'commercial') {
        counts.commercial += r.n;
        continue;
      }
      const slug = TYPE_TO_CATEGORY[r.property_type];
      if (slug) counts[slug] += r.n;
      counts[r.price_period === 'month' ? 'rent' : 'sale'] += r.n;
    }
    return counts;
  },
};