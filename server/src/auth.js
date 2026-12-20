import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { query } from './db.js';

export function signToken(userId) {
  return jwt.sign({ role: 'user', userId }, config.jwtSecret, {
    expiresIn: config.authJwtTtlSeconds,
  });
}

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'auth_required' });
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    if (payload.role !== 'user') return res.status(401).json({ error: 'bad_token' });
    req.auth = { userId: Number(payload.userId) };
    next();
  } catch {
    return res.status(401).json({ error: 'bad_token' });
  }
}

export async function requireKyc(req, res, next) {
  const { rows } = await query('SELECT kyc_status FROM users WHERE id = $1', [req.auth.userId]);
  if (!rows[0]) return res.status(401).json({ error: 'user_not_found' });
  if (rows[0].kyc_status !== 'VERIFIED') {
    return res.status(403).json({ error: 'kyc_required', kyc_status: rows[0].kyc_status });
  }
  next();
}

export async function audit(actorType, actorId, action, detail = {}) {
  try {
    await query(
      'INSERT INTO audit_log (actor_type, actor_id, action, detail) VALUES ($1,$2,$3,$4)',
      [actorType, actorId, action, JSON.stringify(detail)],
    );
  } catch { /* audit must never break the request path */ }
}
