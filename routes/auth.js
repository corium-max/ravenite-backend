import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { User, normalizeEmail, passwordProblem } from '../models/User.js';
import { requireAuth, requireRole, signToken } from '../middleware/auth.js';

const router = Router();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// 10 failed attempts per 15 minutes per IP. Successful logins do not count.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Please try again in 15 minutes.' },
});

router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const remember = req.body?.remember === true;

    if (!email || !password) {
      return res.status(400).json({ error: 'Enter your email and password.' });
    }

    // One message for every failure, so attackers cannot tell which part was wrong.
    const user = password.length > 200 ? null : await User.verifyCredentials(email, password);
    if (!user) {
      return res.status(401).json({ error: 'That email and password combination is not recognised.' });
    }

    await User.recordLogin(user.id);
    res.json({ token: signToken(user, remember), user: User.toPublic(user) });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: User.toPublic(req.user) });
});

router.post('/change-password', requireAuth, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body ?? {};
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
      return res.status(400).json({ error: 'Enter your current and new password.' });
    }
    if (!(await User.checkPassword(req.user, currentPassword))) {
      return res.status(400).json({ error: 'Your current password is not correct.' });
    }
    if (newPassword === currentPassword) {
      return res.status(400).json({ error: 'Choose a password you have not used just now.' });
    }
    const problem = passwordProblem(newPassword, req.user.email);
    if (problem) return res.status(400).json({ error: problem });

    const updated = await User.setPassword(req.user.id, newPassword);
    // The old token is now invalid, so hand back a fresh one.
    res.json({ token: signToken(updated), user: User.toPublic(updated) });
  } catch (err) {
    next(err);
  }
});

// Admin only: create owner or team accounts.
router.post('/users', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const { name, email, password, role = 'owner' } = req.body ?? {};
    const cleanEmail = normalizeEmail(email);

    if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 80) {
      return res.status(400).json({ error: 'Enter a name between 2 and 80 characters.' });
    }
    if (!EMAIL_RE.test(cleanEmail) || cleanEmail.length > 254) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    if (!['admin', 'owner'].includes(role)) {
      return res.status(400).json({ error: 'Role must be admin or owner.' });
    }
    const problem = passwordProblem(password, cleanEmail);
    if (problem) return res.status(400).json({ error: problem });

    try {
      const user = await User.create({ name, email: cleanEmail, password, role });
      res.status(201).json({ user: User.toPublic(user) });
    } catch (err) {
      if (err.code === '23505') {
        return res.status(409).json({ error: 'A user with that email already exists.' });
      }
      throw err;
    }
  } catch (err) {
    next(err);
  }
});

export default router;