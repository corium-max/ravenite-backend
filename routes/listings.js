import { Router } from 'express';
import { Listing, toApi, validateListing } from '../models/Listing.js';
import { Owner, isUuid } from '../models/Owner.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { PURPOSES, STATUSES } from '../constants.js';

const router = Router();
router.use(requireAuth);

const isAdmin = (req) => req.user.role === 'admin';

async function getAccessible(req, res) {
  const id = String(req.params.id).toUpperCase();
  const listing = await Listing.findById(id);
  if (listing && !isAdmin(req)) {
    const mine = await Owner.findByUserId(req.user.id);
    if (!mine || mine.id !== listing.owner_id) {
      res.status(404).json({ error: 'Listing not found.' });
      return null;
    }
  }
  if (!listing) {
    res.status(404).json({ error: 'Listing not found.' });
    return null;
  }
  return listing;
}

const invalid = (res, fields) =>
  res.status(400).json({ error: 'Please fix the highlighted fields.', fields });

// Admin: a real owner who has given consent. Owner login: their own profile.
async function resolveOwner(req, requestedId) {
  if (!isAdmin(req)) {
    const mine = await Owner.findByUserId(req.user.id);
    return mine ? { owner: mine } : { status: 403, error: 'Your owner profile is not set up yet. Please contact Ravenite.' };
  }
  const owner = isUuid(requestedId) ? await Owner.findById(requestedId) : null;
  if (!owner) return { status: 400, fields: { ownerId: 'Choose an owner.' } };
  if (!owner.consent_at) return { status: 400, fields: { ownerId: 'This owner has not agreed to their details being shown.' } };
  return { owner };
}

router.get('/', async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const status = STATUSES.includes(req.query.status) ? req.query.status : undefined;
    const purpose = PURPOSES.includes(req.query.purpose) ? req.query.purpose : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 80) : '';

    let ownerId;
    if (!isAdmin(req)) {
      const mine = await Owner.findByUserId(req.user.id);
      if (!mine) return res.json({ listings: [], total: 0, page, limit });
      ownerId = mine.id;
    }

    const { rows, total } = await Listing.list({ ownerId, search, status, purpose, page, limit });
    res.json({ listings: rows.map(toApi), total, page, limit });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const listing = await getAccessible(req, res);
    if (!listing) return;
    res.json({ listing: toApi(listing), history: await Listing.history(listing.id) });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const submit = req.body?.submit === true;
    const { errors, value } = validateListing(req.body, { draft: !submit });
    if (Object.keys(errors).length) return invalid(res, errors);

    const resolved = await resolveOwner(req, req.body?.ownerId);
    if (!resolved.owner) {
      return resolved.fields ? invalid(res, resolved.fields) : res.status(resolved.status).json({ error: resolved.error });
    }

    // Admins publish straight away. Owners go through approval.
    const status = !submit ? 'Draft' : isAdmin(req) ? 'Available' : 'Pending approval';
    const listing = await Listing.create(value, {
      ownerId: resolved.owner.id, status, createdBy: req.user.id, actor: req.user.name,
    });
    res.status(201).json({ listing: toApi(listing) });
  } catch (err) {
    next(err);
  }
});

router.put('/:id', async (req, res, next) => {
  try {
    const existing = await getAccessible(req, res);
    if (!existing) return;

    const admin = isAdmin(req);
    if (!admin && ['Sold', 'Let', 'Leased', 'Withdrawn', 'Expired'].includes(existing.status)) {
      return res.status(409).json({ error: 'This listing is closed. Please contact Ravenite to reopen it.' });
    }

    const submit = req.body?.submit === true;
    const draftMode = existing.status === 'Draft' && !submit;
    const { errors, value } = validateListing(req.body, { draft: draftMode });
    if (Object.keys(errors).length) return invalid(res, errors);

    let ownerId;
    if (admin && req.body?.ownerId && req.body.ownerId !== existing.owner_id) {
      const resolved = await resolveOwner(req, req.body.ownerId);
      if (!resolved.owner) return invalid(res, resolved.fields ?? { ownerId: 'Choose an owner.' });
      ownerId = resolved.owner.id;
    }

    let nextStatus;
    if (existing.status === 'Draft' && submit) nextStatus = admin ? 'Available' : 'Pending approval';
    else if (!admin && ['Available', 'Under offer'].includes(existing.status)) nextStatus = 'Pending approval';

    const listing = await Listing.update(existing.id, value, { actor: req.user.name, nextStatus, ownerId });
    res.json({ listing: toApi(listing) });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/status', requireRole('admin'), async (req, res, next) => {
  try {
    const next_ = req.body?.status;
    if (!STATUSES.includes(next_)) return res.status(400).json({ error: 'Choose a valid status.' });

    const result = await Listing.setStatus(String(req.params.id).toUpperCase(), next_, req.user.name);
    if (result.notFound) return res.status(404).json({ error: 'Listing not found.' });
    if (result.error) return res.status(409).json({ error: result.error });
    res.json({ listing: toApi(result.listing) });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', requireRole('admin'), async (req, res, next) => {
  try {
    const listing = await getAccessible(req, res);
    if (!listing) return;
    if (!['Draft', 'Withdrawn'].includes(listing.status)) {
      return res.status(409).json({ error: 'Withdraw the listing first. Only drafts and withdrawn listings can be deleted.' });
    }
    await Listing.remove(listing.id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;