import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { PublicListing, PUBLIC_CATEGORIES } from '../models/PublicListing.js';
import { toApi } from '../models/Listing.js';

const router = Router();

router.use(
  rateLimit({
    windowMs: 60 * 1000,
    limit: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests. Please slow down.' },
  }),
);
router.use((_req, res, next) => {
  res.set('Cache-Control', 'public, max-age=30');
  next();
});

// Only what visitors are allowed to see: no street address, owner name or owner id.
function toPublic(row) {
  const l = toApi(row);
  return {
    id: l.id,
    title: l.title,
    purpose: l.purpose,
    propertyType: l.type,
    neighbourhood: l.neighbourhood,
    price: l.price,
    pricePeriod: l.pricePeriod,
    negotiable: l.negotiable,
    noCommission: l.noCommission,
    deposit: l.deposit,
    serviceCharge: l.serviceCharge,
    bedrooms: l.bedrooms,
    bathrooms: l.bathrooms,
    area: l.area,
    parkingSpaces: l.parkingSpaces,
    features: l.features,
    petPolicy: l.petPolicy,
    description: l.description,
    photos: l.photos,
    status: l.status,
    verified: l.verified,
    listedDate: l.listedDate,
  };
}

router.get('/listings', async (req, res, next) => {
  try {
    const category = PUBLIC_CATEGORIES.includes(req.query.category) ? req.query.category : 'all';
    const type = ['sale', 'rent'].includes(req.query.type) ? req.query.type : undefined;
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 60));

    const rows = await PublicListing.list({ category, type, limit });
    res.json({ listings: rows.map(toPublic) });
  } catch (err) {
    next(err);
  }
});

// Must stay above /listings/:id
router.get('/listings/counts', async (_req, res, next) => {
  try {
    res.json({ counts: await PublicListing.counts() });
  } catch (err) {
    next(err);
  }
});

router.get('/listings/:id', async (req, res, next) => {
  try {
    const row = await PublicListing.findById(String(req.params.id).toUpperCase());
    if (!row) return res.status(404).json({ error: 'Listing not found.' });
    res.json({ listing: toPublic(row) });
  } catch (err) {
    next(err);
  }
});

export default router;