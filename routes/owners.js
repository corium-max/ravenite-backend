import { Router } from 'express';
import { Owner, isUuid } from '../models/Owner.js';
import { normalizeEmail } from '../models/User.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth, requireRole('admin'));

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9\s-]{9,15}$/;

router.get('/', async (_req, res, next) => {
  try {
    const rows = await Owner.list();
    res.json({ owners: rows.map(Owner.toApi) });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const b = req.body ?? {};
    const name = typeof b.name === 'string' ? b.name.trim() : '';
    const phone = typeof b.phone === 'string' ? b.phone.trim() : '';
    const email = normalizeEmail(b.email);
    const fields = {};

    if (name.length < 2 || name.length > 80) fields.name = 'Enter a name between 2 and 80 characters.';
    if (!PHONE_RE.test(phone)) fields.phone = 'Enter a valid phone number, e.g. +254 712 345 678.';
    if (email && (!EMAIL_RE.test(email) || email.length > 254)) fields.email = 'Enter a valid email address.';
    if (b.consent !== true) fields.consent = 'The owner must agree to their details being shown.';
    if (b.userId && !isUuid(b.userId)) fields.userId = 'Invalid user account.';

    if (Object.keys(fields).length) {
      return res.status(400).json({ error: 'Please fix the highlighted fields.', fields });
    }

    try {
      const owner = await Owner.create({ name, email, phone, consent: true, userId: b.userId });
      res.status(201).json({ owner: Owner.toApi(owner) });
    } catch (err) {
      if (err.code === '23505') {
        return res.status(409).json({ error: 'An owner with that phone number already exists.', fields: { phone: 'Already in use.' } });
      }
      if (err.code === '23503') {
        return res.status(400).json({ error: 'That user account does not exist.' });
      }
      throw err;
    }
  } catch (err) {
    next(err);
  }
});

export default router;