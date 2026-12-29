import jwt from 'jsonwebtoken';
import { User } from '../models/User.js';

export function signToken(user, remember = false) {
  return jwt.sign(
    { sub: user.id, role: user.role, tv: user.token_version },
    process.env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: remember ? '30d' : '12h' },
  );
}

export async function requireAuth(req, res, next) {
  try {
    const [scheme, token] = (req.headers.authorization || '').split(' ');
    if (scheme !== 'Bearer' || !token) {
      return res.status(401).json({ error: 'You are not signed in.' });
    }

    let payload;
    try {
      payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    } catch {
      return res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
    }

    // Checked on every request so deactivated users and changed passwords take effect at once.
    const user = await User.findById(payload.sub);
    if (!user || !user.is_active || user.token_version !== payload.tv) {
      return res.status(401).json({ error: 'Your session is no longer valid. Please sign in again.' });
    }

    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

export const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user?.role)
    ? next()
    : res.status(403).json({ error: 'You do not have permission to do that.' });