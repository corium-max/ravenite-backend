import { Router } from 'express';
import crypto from 'node:crypto';
import { rateLimit } from 'express-rate-limit';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

const limiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many uploads. Please wait a few minutes.' },
});

const FOLDER = 'ravenite/listings';
const ALLOWED_FORMATS = 'jpg,jpeg,png,webp';

// Returns a short-lived signature. The API secret never leaves the server.
router.post('/signature', limiter, (_req, res) => {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;

  if (!cloudName || !apiKey || !apiSecret) {
    return res.status(503).json({ error: 'Photo uploads are not set up yet.' });
  }

  const timestamp = Math.round(Date.now() / 1000);

  // Cloudinary signs the parameters sorted alphabetically, followed by the secret.
  const toSign = `allowed_formats=${ALLOWED_FORMATS}&folder=${FOLDER}&timestamp=${timestamp}`;
  const signature = crypto.createHash('sha1').update(toSign + apiSecret).digest('hex');

  res.json({ cloudName, apiKey, timestamp, signature, folder: FOLDER, allowedFormats: ALLOWED_FORMATS });
});

export default router;