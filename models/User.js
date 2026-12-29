import bcrypt from 'bcryptjs';
import { query } from '../db.js';

const ROUNDS = 12;

// Compared against when an email does not exist, so a missing account and a
// wrong password take about the same time (stops email guessing by timing).
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', ROUNDS);

export const normalizeEmail = (value) => String(value ?? '').trim().toLowerCase();

export function passwordProblem(password, email = '') {
  if (typeof password !== 'string' || !password) return 'Password is required.';
  if (password.length < 10) return 'Use at least 10 characters.';
  // bcrypt silently ignores anything past 72 bytes, so refuse longer passwords.
  if (Buffer.byteLength(password, 'utf8') > 72) return 'Password is too long (72 bytes maximum).';
  if (email && password.toLowerCase() === normalizeEmail(email)) return 'Password cannot be the same as the email.';
  return null;
}

export const User = {
  toPublic: (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role }),

  async findByEmail(email) {
    const { rows } = await query('SELECT * FROM users WHERE LOWER(email) = $1', [normalizeEmail(email)]);
    return rows[0] ?? null;
  },

  async findById(id) {
    const { rows } = await query('SELECT * FROM users WHERE id = $1', [id]);
    return rows[0] ?? null;
  },

  async create({ name, email, password, role = 'owner' }) {
    const hash = await bcrypt.hash(password, ROUNDS);
    const { rows } = await query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [name.trim(), normalizeEmail(email), hash, role],
    );
    return rows[0];
  },

  checkPassword: (user, password) => bcrypt.compare(password, user.password_hash),

  async verifyCredentials(email, password) {
    const user = await User.findByEmail(email);
    const match = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
    if (!user || !match || !user.is_active) return null;
    return user;
  },

  async recordLogin(id) {
    await query('UPDATE users SET last_login_at = NOW() WHERE id = $1', [id]);
  },

  // Bumping token_version signs the user out everywhere else.
  async setPassword(id, newPassword) {
    const hash = await bcrypt.hash(newPassword, ROUNDS);
    const { rows } = await query(
      `UPDATE users
          SET password_hash = $2, token_version = token_version + 1, updated_at = NOW()
        WHERE id = $1 RETURNING *`,
      [id, hash],
    );
    return rows[0];
  },
};