import { pool, query } from '../db.js';
import {
  COMMERCIAL_TYPES, FEATURES, LISTING_LIFETIME_DAYS, MAX_PHOTOS, MIN_PHOTOS,
  NEIGHBOURHOODS, PET_POLICIES, PURPOSES, RESIDENTIAL_TYPES,
} from '../constants.js';

/* ------------------------------ validation ------------------------------ */
const toInt = (v) => {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isInteger(n) ? n : NaN;
};

function intField(body, key, errors, { label, min = 0, max, def = 0, required = false }) {
  const n = toInt(body[key]);
  if (Number.isNaN(n)) { errors[key] = `${label} must be a whole number.`; return def; }
  if (n === null) { if (required) errors[key] = `${label} is required.`; return def; }
  if (n < min || n > max) { errors[key] = `${label} must be between ${min} and ${max}.`; return def; }
  return n;
}

function isHttpsUrl(value) {
  if (typeof value !== 'string' || value.length > 500) return false;
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
}

/** Returns { errors, value }. Drafts only need the basics; everything else is required to publish. */
export function validateListing(body = {}, { draft = false } = {}) {
  const errors = {};
  const b = body ?? {};

  const title = typeof b.title === 'string' ? b.title.trim() : '';
  if (title.length < (draft ? 3 : 5) || title.length > 120) {
    errors.title = `Enter a title of ${draft ? 3 : 5} to 120 characters.`;
  }

  const purpose = b.purpose;
  if (!PURPOSES.includes(purpose)) errors.purpose = 'Choose homes for rent, homes for sale or commercial spaces.';
  const residential = purpose !== 'commercial';

  const allowedTypes = residential ? RESIDENTIAL_TYPES : COMMERCIAL_TYPES;
  if (!allowedTypes.includes(b.propertyType)) errors.propertyType = 'Choose a property type that matches the purpose.';

  if (!NEIGHBOURHOODS.includes(b.neighbourhood)) errors.neighbourhood = 'Choose a neighbourhood.';

  const address = typeof b.address === 'string' ? b.address.trim() : '';
  if (address.length > 200) errors.address = 'Keep the address under 200 characters.';
  else if (!draft && address.length < 3) errors.address = 'Enter the street address.';

  let pricePeriod = 'once';
  if (purpose === 'rent') pricePeriod = 'month';
  else if (purpose === 'commercial') {
    if (b.pricePeriod === 'once' || b.pricePeriod === 'month') pricePeriod = b.pricePeriod;
    else errors.pricePeriod = 'Choose whether this commercial space is for sale or lease.';
  }

  const price = intField(b, 'price', errors, {
    label: 'Price', min: draft ? 0 : 1, max: 100_000_000_000, required: !draft,
  });

  const money = (key, label) => {
    if (pricePeriod !== 'month') return null;
    const n = toInt(b[key]);
    if (n === null) return null;
    if (Number.isNaN(n) || n < 0 || n > 100_000_000_000) { errors[key] = `${label} must be zero or more.`; return null; }
    return n;
  };
  const deposit = money('deposit', 'Deposit');
  const serviceCharge = money('serviceCharge', 'Service charge');

  let bedrooms = 0;
  let bathrooms = 0;
  let parkingSpaces = 0;
  if (residential) {
    bedrooms = intField(b, 'bedrooms', errors, { label: 'Bedrooms', max: 20 });
    bathrooms = intField(b, 'bathrooms', errors, { label: 'Bathrooms', min: draft ? 0 : 1, max: 20, required: !draft });
    parkingSpaces = intField(b, 'parkingSpaces', errors, { label: 'Parking spaces', max: 50 });
  } else {
    bathrooms = intField(b, 'bathrooms', errors, { label: 'Bathrooms', max: 50 });
    parkingSpaces = intField(b, 'parkingSpaces', errors, { label: 'Parking spaces', max: 500 });
  }
  const areaSqm = intField(b, 'areaSqm', errors, {
    label: 'Floor area', min: draft ? 0 : 1, max: 1_000_000, required: !draft,
  });

  let features = [];
  if (b.features !== undefined) {
    if (!Array.isArray(b.features) || b.features.some((f) => !FEATURES.includes(f))) {
      errors.features = 'One or more features are not recognised.';
    } else {
      features = [...new Set(b.features)];
    }
  }

  const petPolicy = residential ? (b.petPolicy ?? 'not_specified') : 'not_specified';
  if (!PET_POLICIES.includes(petPolicy)) errors.petPolicy = 'Choose a pet policy from the list.';

  const description = typeof b.description === 'string' ? b.description.trim() : '';
  if (description.length > 3000) errors.description = 'Keep the description under 3,000 characters.';
  else if (!draft && description.length < 20) errors.description = 'Write at least 20 characters about the home.';

  const photos = Array.isArray(b.photos) ? b.photos : [];
  if (b.photos !== undefined && !Array.isArray(b.photos)) errors.photos = 'Photos must be a list of links.';
  else if (photos.length > MAX_PHOTOS) errors.photos = `Add at most ${MAX_PHOTOS} photos.`;
  else if (photos.some((p) => !isHttpsUrl(p))) errors.photos = 'Every photo must be a secure (https) link.';
  else if (!draft && photos.length < MIN_PHOTOS) errors.photos = `Add at least ${MIN_PHOTOS} photos.`;

  return {
    errors,
    value: {
      title, purpose, propertyType: b.propertyType, neighbourhood: b.neighbourhood, address,
      price, pricePeriod, negotiable: b.negotiable === true, noCommission: b.noCommission !== false,
      deposit, serviceCharge, bedrooms, bathrooms, areaSqm, parkingSpaces,
      features, petPolicy, description, photos: [...new Set(photos)],
    },
  };
}

/* ------------------------------ status rules ------------------------------ */
export const closingStatus = (l) =>
  l.purpose === 'rent' ? 'Let'
    : l.purpose === 'commercial' && l.price_period === 'month' ? 'Leased'
      : 'Sold';

// 'CLOSE' means Sold, Let or Leased, whichever fits the listing.
const TRANSITIONS = {
  Draft: ['Pending approval', 'Available', 'Withdrawn'],
  'Pending approval': ['Available', 'Draft', 'Withdrawn'],
  Available: ['Under offer', 'CLOSE', 'Withdrawn', 'Expired'],
  'Under offer': ['Available', 'CLOSE', 'Withdrawn'],
  Sold: ['Available'],
  Let: ['Available'],
  Leased: ['Available'],
  Withdrawn: ['Available', 'Draft'],
  Expired: ['Available', 'Withdrawn'],
};

function completenessProblem(row) {
  if (Number(row.price) <= 0) return 'Add a price before publishing.';
  if (!row.address) return 'Add the street address before publishing.';
  if (row.area_sqm <= 0) return 'Add the floor area before publishing.';
  if (row.description.length < 20) return 'Add a description before publishing.';
  if (row.photos.length < MIN_PHOTOS) return `Add at least ${MIN_PHOTOS} photos before publishing.`;
  return null;
}

/* -------------------------------- mapping -------------------------------- */
const dateOnly = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);
const num = (v) => (v === null || v === undefined ? null : Number(v));
const addDays = (date, days) => new Date(date.getTime() + days * 86_400_000);

export const toApi = (r) => ({
  id: r.id,
  title: r.title,
  purpose: r.purpose,
  type: r.property_type,
  neighbourhood: r.neighbourhood,
  address: r.address,
  price: num(r.price),
  pricePeriod: r.price_period,
  negotiable: r.negotiable,
  noCommission: r.no_commission,
  deposit: num(r.deposit),
  serviceCharge: num(r.service_charge),
  bedrooms: r.bedrooms,
  bathrooms: r.bathrooms,
  area: r.area_sqm,
  parkingSpaces: r.parking_spaces,
  features: r.features,
  petPolicy: r.pet_policy,
  description: r.description,
  photos: r.photos,
  image: r.photos[0] ?? null,
  status: r.status,
  ownerId: r.owner_id,
  ownerName: r.owner_name,
  verified: r.owner_verification === 'Verified',
  featured: r.featured,
  views: r.views,
  enquiries: 0,
  listedDate: dateOnly(r.listed_at),
  updatedAt: dateOnly(r.updated_at),
  createdAt: dateOnly(r.created_at),
  expiryDate: dateOnly(r.expires_at),
});

const SELECT = `
  SELECT l.*, o.name AS owner_name, o.verification AS owner_verification
    FROM listings l
    JOIN owners o ON o.id = l.owner_id`;

const logHistory = (db, listingId, kind, oldValue, newValue, actor) =>
  db.query(
    `INSERT INTO listing_history (listing_id, kind, old_value, new_value, actor)
     VALUES ($1, $2, $3, $4, $5)`,
    [listingId, kind, oldValue, newValue, actor],
  );

const fieldValues = (v) => [
  v.title, v.purpose, v.propertyType, v.neighbourhood, v.address, v.price, v.pricePeriod,
  v.negotiable, v.noCommission, v.deposit, v.serviceCharge, v.bedrooms, v.bathrooms,
  v.areaSqm, v.parkingSpaces, v.features, v.petPolicy, v.description, v.photos,
];

/* --------------------------------- model --------------------------------- */
export const Listing = {
  toApi,

  async findById(id) {
    const { rows } = await query(`${SELECT} WHERE l.id = $1`, [id]);
    return rows[0] ?? null;
  },

  async list({ ownerId, search, status, purpose, page = 1, limit = 50 } = {}) {
    const where = [];
    const params = [];
    const add = (sql, value) => {
      params.push(value);
      where.push(sql.replaceAll('?', `$${params.length}`));
    };
    if (ownerId) add('l.owner_id = ?', ownerId);
    if (status) add('l.status = ?', status);
    if (purpose) add('l.purpose = ?', purpose);
    if (search) {
      const escaped = search.replace(/[\\%_]/g, (c) => `\\${c}`);
      add('(l.title ILIKE ? OR l.id ILIKE ? OR l.neighbourhood ILIKE ?)', `%${escaped}%`);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const { rows: count } = await query(`SELECT COUNT(*)::int AS total FROM listings l ${clause}`, params);
    const { rows } = await query(
      `${SELECT} ${clause} ORDER BY l.created_at DESC, l.id DESC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, (page - 1) * limit],
    );
    return { rows, total: count[0].total };
  },

  async create(v, { ownerId, status, createdBy, actor }) {
    const publishing = status === 'Available';
    const now = new Date();
    const { rows } = await query(
      `INSERT INTO listings (
         title, purpose, property_type, neighbourhood, address, price, price_period,
         negotiable, no_commission, deposit, service_charge, bedrooms, bathrooms,
         area_sqm, parking_spaces, features, pet_policy, description, photos,
         status, owner_id, created_by, listed_at, expires_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)
       RETURNING id`,
      [
        ...fieldValues(v), status, ownerId, createdBy,
        publishing ? now : null,
        publishing ? addDays(now, LISTING_LIFETIME_DAYS) : null,
      ],
    );
    const id = rows[0].id;
    await logHistory(pool, id, 'status', null, status, actor);
    return Listing.findById(id);
  },

  /** nextStatus and ownerId are optional. Returns null when the listing does not exist. */
  async update(id, v, { actor, nextStatus, ownerId }) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query('SELECT * FROM listings WHERE id = $1 FOR UPDATE', [id]);
      const old = rows[0];
      if (!old) { await client.query('ROLLBACK'); return null; }

      const status = nextStatus ?? old.status;
      const becomingAvailable = status === 'Available' && old.status !== 'Available';
      const expires = addDays(new Date(), LISTING_LIFETIME_DAYS);

      await client.query(
        `UPDATE listings SET
           title = $2, purpose = $3, property_type = $4, neighbourhood = $5, address = $6,
           price = $7, price_period = $8, negotiable = $9, no_commission = $10,
           deposit = $11, service_charge = $12, bedrooms = $13, bathrooms = $14,
           area_sqm = $15, parking_spaces = $16, features = $17, pet_policy = $18,
           description = $19, photos = $20, status = $21, owner_id = $22,
           listed_at  = CASE WHEN $23::boolean THEN COALESCE(listed_at, NOW()) ELSE listed_at END,
           expires_at = CASE WHEN $23::boolean THEN $24::timestamptz ELSE expires_at END,
           updated_at = NOW()
         WHERE id = $1`,
        [id, ...fieldValues(v), status, ownerId ?? old.owner_id, becomingAvailable, expires],
      );

      if (Number(old.price) !== v.price) {
        await logHistory(client, id, 'price', String(old.price), String(v.price), actor);
      }
      if (status !== old.status) {
        await logHistory(client, id, 'status', old.status, status, actor);
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
    return Listing.findById(id);
  },

  /** Returns { listing } on success, { notFound: true } or { error } otherwise. */
  async setStatus(id, next, actor) {
    const client = await pool.connect();
    let result;
    try {
      await client.query('BEGIN');
      const { rows } = await client.query('SELECT * FROM listings WHERE id = $1 FOR UPDATE', [id]);
      const cur = rows[0];

      if (!cur) {
        result = { notFound: true };
      } else if (cur.status === next) {
        result = { error: `This listing is already ${next}.` };
      } else {
        const allowed = (TRANSITIONS[cur.status] ?? []).map((s) => (s === 'CLOSE' ? closingStatus(cur) : s));
        const problem = next === 'Available' && ['Draft', 'Pending approval'].includes(cur.status)
          ? completenessProblem(cur) : null;

        if (!allowed.includes(next)) result = { error: `A ${cur.status} listing cannot be changed to ${next}.` };
        else if (problem) result = { error: problem };
        else {
          const becomingAvailable = next === 'Available';
          await client.query(
            `UPDATE listings SET status = $2,
               listed_at  = CASE WHEN $3::boolean THEN COALESCE(listed_at, NOW()) ELSE listed_at END,
               expires_at = CASE WHEN $3::boolean THEN $4::timestamptz ELSE expires_at END,
               updated_at = NOW()
             WHERE id = $1`,
            [id, next, becomingAvailable, addDays(new Date(), LISTING_LIFETIME_DAYS)],
          );
          await logHistory(client, id, 'status', cur.status, next, actor);
          result = { ok: true };
        }
      }
      await client.query(result.ok ? 'COMMIT' : 'ROLLBACK');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
    return result.ok ? { listing: await Listing.findById(id) } : result;
  },

  async remove(id) {
    const { rowCount } = await query('DELETE FROM listings WHERE id = $1', [id]);
    return rowCount > 0;
  },

  async history(id) {
    const { rows } = await query(
      `SELECT kind, old_value, new_value, actor, created_at
         FROM listing_history WHERE listing_id = $1
        ORDER BY created_at DESC, id DESC LIMIT 50`,
      [id],
    );
    return rows.map((r) => ({
      kind: r.kind, from: r.old_value, to: r.new_value, actor: r.actor, at: r.created_at,
    }));
  },
};